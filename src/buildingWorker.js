// Fetches a tile of buildings (scripts/prep_buildings.py) and turns it into GPU buffers, off the
// main thread. Buildings are sorted tallest first, and so is everything made from them.
//   points  Int16 x 4 per vertex: x, z (tile units), height, ground (0.1 m). Each ring ends with a
//           copy of its first vertex, height 0. Walls run from each vertex to the next
//   roofs   Uint32 indices into points
//   heights, wallEnd, roofEnd   per building: its height, and where its walls and roof end
import earcut from 'three/src/extras/lib/earcut.js';

async function load(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

function build(buffer) {
  const [n, nRings, nVerts] = new Uint32Array(buffer, 0, 3);
  let at = 12;
  const take = (Type, count) => { const a = new Type(buffer, at, count); at += count * Type.BYTES_PER_ELEMENT; return a; };
  const heights = take(Uint16Array, n).slice(), ground = take(Int16Array, n), ringsOf = take(Uint8Array, n + (n % 2));
  const ringSize = take(Uint16Array, nRings), dx = take(Int16Array, nVerts), dz = take(Int16Array, nVerts);

  const points = new Int16Array((nVerts + nRings) * 4);
  const wallEnd = new Uint32Array(n), roofEnd = new Uint32Array(n);
  const roofs = new Uint32Array((nVerts + 2 * nRings) * 3);
  let p = 0, v = 0, r = 0, o = 0, x = 0, z = 0;
  for (let b = 0; b < n; b++) {
    const first = p, holes = [], flat = [], index = [];
    for (let k = 0; k < ringsOf[b]; k++, r++) {
      const start = p;
      if (k) holes.push(flat.length / 2);
      for (let i = 0; i < ringSize[r]; i++, v++, p++) {
        x += dx[v]; z += dz[v];
        points.set([x, z, heights[b], ground[b]], p * 4);
        flat.push(x, z);
        index.push(p);
      }
      points.set([points[start * 4], points[start * 4 + 1], 0, ground[b]], p++ * 4);
    }
    for (const i of earcut(flat, holes)) roofs[o++] = index[i];
    // Roofs face up
    for (let t = b ? roofEnd[b - 1] : 0; t < o; t += 3) {
      const [i, j, k] = [roofs[t] * 4, roofs[t + 1] * 4, roofs[t + 2] * 4];
      const area = (points[j] - points[i]) * (points[k + 1] - points[i + 1]) - (points[j + 1] - points[i + 1]) * (points[k] - points[i]);
      if (area > 0) { const s = roofs[t + 1]; roofs[t + 1] = roofs[t + 2]; roofs[t + 2] = s; }
    }
    wallEnd[b] = p;
    roofEnd[b] = o;
  }
  return { points, roofs: roofs.slice(0, o), heights, wallEnd, roofEnd };
}

self.onmessage = async ({ data: { id, url } }) => {
  try {
    const t = build(await load(url));
    self.postMessage({ id, ...t }, Object.values(t).map((a) => a.buffer));
  } catch (error) {
    self.postMessage({ id, error: String(error) });
  }
};
