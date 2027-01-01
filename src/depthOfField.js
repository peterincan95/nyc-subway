// Tilt-shift depth of field, as in ../oshkosh: sharp at the distance of the screen's centre, and
// blurrier the further in front or behind, relative to the distance (like a lens up close to a
// model). Scales with the camera's tilt, so the top-down overview stays sharp.
//
// It blurs the still layers (staticPass.js), so it costs nothing while the camera rests. Each of
// the frames averaged there turns the blur's pattern a little, which makes it smooth. Fireflies
// are drawn afterwards and blur themselves, growing and dimming by the same amount.
import * as THREE from 'three';
import { CONFIG } from './config.js';

const SCALE = 0.003;               // dof.strength -> blur radius, as a part of the screen's height, per unit of relative distance
export const DOF = {
  uDof: { value: new THREE.Vector4(1, 0, 0, 0) },      // focus (m), strength, largest radius (part of the screen's height), sharp range
  uNearFar: { value: new THREE.Vector2(1, 2) },
};
export const DOF_GLSL = /* glsl */ `
  uniform vec4 uDof;
  // Blur radius at a distance along the view, as a part of the screen's height
  float blurAt(float d) { return min(max(abs(uDof.x - d) / max(d, 1.0) - uDof.w, 0.0) * uDof.y, uDof.z); }`;

export const DOF_FRAGMENT = /* glsl */ `
  uniform sampler2D uColor;
  uniform highp sampler2D uDepth;
  uniform vec2 uNearFar;
  uniform vec2 uSize;             // px
  uniform float uTurn;
  uniform int uTaps;
  varying vec2 vUv;
  ${DOF_GLSL}
  float viewDist(vec2 uv) {
    float z = texture2D(uDepth, uv).r * 2.0 - 1.0;
    return 2.0 * uNearFar.x * uNearFar.y / (uNearFar.y + uNearFar.x - z * (uNearFar.y - uNearFar.x));
  }
  void main() {
    float here = viewDist(vUv);
    float mine = blurAt(here) * uSize.y;
    vec3 own = texture2D(uColor, vUv).rgb;
    // Something in front may blur over this point, so look as far as the largest blur
    float reach = uDof.z * uSize.y;
    vec3 sum = own;
    float total = 1.0;
    for (int i = 0; i < uTaps; i++) {
      float r = sqrt((float(i) + 0.5) / float(uTaps)) * reach, a = float(i) * 2.39996323 + uTurn;
      vec2 uv = vUv + vec2(cos(a), sin(a)) * r / uSize;
      float there = viewDist(uv), blur = blurAt(there) * uSize.y;
      // What lies behind can't spread over what is in front of it and sharper
      if (there > here) blur = min(blur, mine);
      float w = smoothstep(r - 1.0, r + 1.0, blur);
      sum += texture2D(uColor, uv).rgb * w;
      total += w;
    }
    gl_FragColor = vec4(sum / total, 1.0);
  }`;

/** Each frame. tilt: 0 top-down to 1 tilted; focus: m to the point at the screen's centre */
export function updateDof(camera, tilt, focus) {
  const { strength, maxBlur, sharpRange } = CONFIG.dof;
  DOF.uDof.value.set(focus, strength * SCALE * tilt, maxBlur * tilt, sharpRange);
  DOF.uNearFar.value.set(camera.near, camera.far);
}
export const dofOn = () => DOF.uDof.value.y > 1e-5 && DOF.uDof.value.z > 1e-5;
