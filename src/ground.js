// How a round marker looks lying on the ground, as a 2 x 2 matrix for the screen (px, y down)
import * as THREE from 'three';
import { CONFIG } from './config.js';

/** Facing the camera: unchanged. [a, b, c, d] as in CSS matrix() */
export const FACING = [1, 0, 0, 1];

const p = new THREE.Vector3();

/** At a station: full size along the widest direction, squashed by the camera's tilt across it */
export function lieFlat(camera, { x, y = 0, z }, width, height) {
  const step = camera.position.distanceTo(p.set(x, y, z)) * 1e-3;
  const at = (dx, dz) => {
    p.set(x + dx, y * CONFIG.land.exaggeration, z + dz).project(camera);
    return [p.x * width / 2, -p.y * height / 2];
  };
  const o = at(0, 0), e = at(step, 0), s = at(0, step);
  const ex = e[0] - o[0], ey = e[1] - o[1], sx = s[0] - o[0], sy = s[1] - o[1];
  // The ground's map to the screen is M; the root of M Mt is the same ellipse without the map's heading
  const a = ex * ex + sx * sx, b = ex * ey + sx * sy, d = ey * ey + sy * sy;
  const det = Math.sqrt(Math.max(a * d - b * b, 0));
  const largest = (a + d) / 2 + Math.hypot((a - d) / 2, b);
  const k = Math.sqrt(a + d + 2 * det) * Math.sqrt(largest);
  if (!(k > 0) || !(det > largest * 1e-3)) return FACING;     // edge-on or behind the camera
  return [(a + det) / k, b / k, b / k, (d + det) / k];
}
