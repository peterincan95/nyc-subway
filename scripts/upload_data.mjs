// Uploads public/data to Cloudflare R2, where the live site loads it from.
//
// Files go under a version folder and are cached for a year, so after changing the data, upload to a new
// folder and point VITE_DATA_URL in .github/workflows/deploy-pages.yml at it. They are gzipped, with
// Content-Encoding: gzip, so browsers unzip them. Two kinds go up as they are: images, and the buildings'
// .bin files, which are gzip files already that the app unzips itself.
// Several uploads run at once, each tried three times. Finished files are listed in
// .cache/uploaded-<bucket>-<version>.txt, so running it again carries on where it stopped.
// With --check it downloads every file instead (as stored, through wrangler) and compares SHA-256 with the local copy.
//
// Needs a one-time `npx wrangler login`. Run from the repo root:
//   node scripts/upload_data.mjs nyc-subway-data 2027-01 [--check]
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

const args = process.argv.slice(2), check = args.includes('--check');
const [bucket, version] = args.filter((a) => !a.startsWith('--'));
if (!bucket || !version) {
  console.error('Usage: node scripts/upload_data.mjs <bucket> <version> [--check]');
  process.exit(1);
}
const PARALLEL = 12;
// Run directly: npx in many processes at once crashes
const WRANGLER = join(dirname(createRequire(import.meta.url).resolve('wrangler')), '../bin/wrangler.js');
const SOURCE = 'public/data';
const TYPES = { bin: 'application/octet-stream', json: 'application/json', jpg: 'image/jpeg', png: 'image/png' };
const zips = (key) => /\.(bin|json)$/.test(key) && !/^buildings\/.*\.bin$/.test(key);

const files = readdirSync(SOURCE, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
  .map((f) => join(f.parentPath, f.name).replaceAll('\\', '/').slice(SOURCE.length + 1));
mkdirSync('.cache', { recursive: true });
const doneList = `.cache/uploaded-${bucket}-${version}.txt`;
const done = new Set(!check && existsSync(doneList) ? readFileSync(doneList, 'utf8').split('\n') : []);
const todo = files.filter((key) => !done.has(key));
const temp = mkdtempSync(join(tmpdir(), 'nyc-subway-upload-'));
console.log(`${check ? 'Checking' : 'Uploading'}: ${files.length} files, ${todo.length} to go, ${PARALLEL} at once`);

/** Runs wrangler; resolves to null, or what went wrong */
function wrangler(...rest) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [WRANGLER, 'r2', 'object', ...rest, '--remote'],
      { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' } });
    let out = '';
    child.stdout.on('data', (c) => (out += c));
    child.stderr.on('data', (c) => (out += c));
    child.on('close', (code) => resolve(code === 0 ? null : out.trim().split('\n').slice(-3).join(' ') || `exit ${code}`));
  });
}

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
async function handle(key, n) {
  const file = join(temp, `${n}`), local = join(SOURCE, key);
  if (check) {
    const error = await wrangler('get', `${bucket}/${version}/${key}`, '--file', file);
    if (error) return error;
    let got = readFileSync(file);
    // Wrangler gives back unzipped bytes; unzip here in case a version of it doesn't
    if (zips(key) && got[0] === 0x1f && got[1] === 0x8b) got = gunzipSync(got);
    rmSync(file);
    return sha(got) === sha(readFileSync(local)) ? null : 'differs from the local copy';
  }
  if (zips(key)) writeFileSync(file, gzipSync(readFileSync(local), { level: 9 }));
  const error = await wrangler('put', `${bucket}/${version}/${key}`, '--file', zips(key) ? file : local,
    '--content-type', TYPES[key.split('.').pop()], ...(zips(key) ? ['--content-encoding', 'gzip'] : []),
    '--cache-control', 'public, max-age=31536000, immutable');
  if (!error) appendFileSync(doneList, `${key}\n`);
  return error;
}

const started = Date.now();
let next = 0, ok = 0, failed = 0, reported = 0;
function report(force) {
  if (!force && Date.now() - reported < 5000) return;
  reported = Date.now();
  const rate = ok / ((reported - started) / 1000);
  console.log(`${ok}/${todo.length} done, ${failed} failed, ${rate.toFixed(1)}/s, ${Math.round((todo.length - ok - failed) / rate) || 0} s left`);
}
await Promise.all(Array.from({ length: PARALLEL }, async () => {
  while (next < todo.length) {
    const n = next++, key = todo[n];
    let error;
    for (let attempt = 1; attempt <= 3; attempt++) {
      error = await handle(key, n).catch(String);   // Windows now and then refuses to start a process: try again
      if (!error) break;
      await new Promise((r) => setTimeout(r, 3000 * attempt));
    }
    if (error) { failed++; console.log(`Failed ${key}: ${error}`); } else ok++;
    report();
  }
}));
report(true);
rmSync(temp, { recursive: true, force: true });
if (failed) { console.log(`${failed} failed: run it again`); process.exitCode = 1; }
else console.log(check ? 'Every file matches' : `Done. VITE_DATA_URL: https://${bucket}.peteratwoodmaps.com/${version}/`);
