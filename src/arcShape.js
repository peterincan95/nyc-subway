// The shape arcs and fireflies share: a parabola over the straight line between two stations,
// its height a fixed fraction of the distance. So every arc is the same curve at another size,
// and one small table turns distance along the curve into a position on it.
import { CONFIG } from './config.js';

export const ARC_GLSL = /* glsl */ `
  uniform sampler2D uStations;
  uniform float uArcHeight;
  vec2 stationAt(float i) { return texelFetch(uStations, ivec2(int(i + 0.5), 0), 0).xy; }
  float stationClass(float i) { return texelFetch(uStations, ivec2(int(i + 0.5), 0), 0).z; }   // its borough
  vec3 arcPoint(vec2 a, vec2 b, float t) {
    vec2 p = mix(a, b, t);
    return vec3(p.x, uArcHeight * distance(a, b) * 4.0 * t * (1.0 - t), p.y);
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
