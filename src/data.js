// Loads the prepared data (scripts/). An hour's file is fetched when first needed and the last
// few are kept, so a longer period only adds files, not memory.
import { CONFIG } from './config.js';

const KEEP = 8;

/** Where the data is: the published site's is on Cloudflare R2 (set in the deploy workflow) */
export const DATA_URL = import.meta.env.VITE_DATA_URL || CONFIG.dataPath;

async function get(file) {
  const r = await fetch(DATA_URL + file);
  if (!r.ok) throw new Error(`${file}: ${r.status}`);
  return r;
}

/** How many of an hour's pairs have at least minRiders, both ways together: the first n, as they're busiest first */
export function countPairs(pairs, riderStep, minRiders) {
  const min = minRiders / riderStep;
  let lo = 0, hi = pairs.length / 4;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (pairs[mid * 4 + 2] + pairs[mid * 4 + 3] >= min) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** Only the pairs with station i at one end, still busiest first */
export function pairsOf(pairs, i) {
  const out = [];
  for (let k = 0; k < pairs.length; k += 4) {
    if (pairs[k] === i || pairs[k + 1] === i) out.push(pairs[k], pairs[k + 1], pairs[k + 2], pairs[k + 3]);
  }
  return new Uint16Array(out);
}

export async function loadData() {
  const [meta, totals, land, coast, routes] = await Promise.all([
    get('stations.json').then((r) => r.json()),
    get('totals.bin').then((r) => r.arrayBuffer()),
    get('land.bin').then((r) => r.arrayBuffer()),
    get('coast.bin').then((r) => r.arrayBuffer()),
    get('routes.bin').then((r) => r.arrayBuffer()),
  ]);
  const totalsArray = new Float32Array(totals);
  const perHour = meta.stations.length * 2;
  const cache = new Map();

  /** The hour's pairs, Uint16 x 4 each: station a, station b, riders a to b, riders b to a */
  function pairs(day, hour) {
    const key = `${meta.days[day].id}/${String(hour).padStart(2, '0')}`;
    let p = cache.get(key);
    if (p) cache.delete(key);          // put back last: the oldest are dropped first
    else {
      p = get(`od/${key}.bin`).then((r) => r.arrayBuffer()).then((b) => new Uint16Array(b));
      p.catch(() => cache.delete(key));
    }
    cache.set(key, p);
    if (cache.size > KEEP) cache.delete(cache.keys().next().value);
    return p;
  }

  /** An hour's [departures, arrivals] per station */
  const totalsOf = (day, hour) => totalsArray.subarray((day * 24 + hour) * perHour, (day * 24 + hour + 1) * perHour);

  return {
    meta, land, coast, routes, pairs,
    /** What one step of an hour's pairs is worth, in riders */
    riderStep: (day, hour) => meta.days[day].hours[hour].step,
    /** hour may be just before or after the day's: then it is the day next to it, the first following the last */
    preload(day, hour) {
      const week = meta.days.length * 24, t = (day * 24 + hour + week) % week;
      pairs(Math.floor(t / 24), t % 24).catch(() => {});
    },
    totals: totalsOf,
    /** The totals of each of a day's 24 hours */
    day: (day) => Array.from({ length: 24 }, (_, hour) => totalsOf(day, hour)),
  };
}
