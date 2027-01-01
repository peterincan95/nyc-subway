// The shape arcs and fireflies share: a parabola over the straight line between two stations,
// its height a fixed fraction of the distance (plus the ground's at its ends). So every arc is the same curve at another size,
// and one small table turns distance along the curve into a position on it.
import { CONFIG } from './config.js';

export const ARC_GLSL = /* glsl */ `
  uniform sampler2D uStations;
  uniform float uArcHeight;
  uniform float uTerrain;
  // x, z, height of the ground
  vec3 stationAt(float i) { return texelFetch(uStations, ivec2(int(i + 0.5), 0), 0).xyw * vec3(1.0, 1.0, uTerrain); }
  float stationClass(float i) { return texelFetch(uStations, ivec2(int(i + 0.5), 0), 0).z; }   // its borough
  vec3 arcPoint(vec3 a, vec3 b, float t) {
    vec3 p = mix(a, b, t);
    return vec3(p.x, p.z + uArcHeight * distance(a.xy, b.xy) * 4.0 * t * (1.0 - t), p.y);
  }`;

export const STEPS = 32;
/** { table: t at STEPS + 1 even steps along the curve, length: of the curve, × the distance } */
export function arcLengthTable(height = CONFIG.arcs.height) {
  const N = 2048, at = new Float64Array(N + 1);
  for (let i = 1; i <= N; i++) {
    const slope = 4 * height * (1 - (2 * (i - 0.5)) / N);
    at[i] = at[i - 1] + Math.hypot(1, slope) / N;
  }
  const table = [];
  for (let k = 0, i = 0; k <= STEPS; k++) {
    const s = (at[N] * k) / STEPS;
    while (i < N && at[i + 1] < s) i++;
    table.push(Math.min(1, (i + (s - at[i]) / (at[i + 1] - at[i] || 1)) / N));
  }
  return { table, length: at[N] };
}
