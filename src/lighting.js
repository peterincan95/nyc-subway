// The sun and sky every solid thing on the map is lit by: one sun lamp, and sky light from above
// fading to ground light from below (as three.js' hemisphere light, and ../oshkosh). Brightness
// 1 on both leaves a flat surface facing the light at its own colour.
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { SHADOW, SHADOW_GLSL } from './shadows.js';

export const LIGHT = {
  ...SHADOW,
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },      // towards the sun
  uSunLight: { value: new THREE.Color() },             // colour x brightness, linear
  uSkyLight: { value: new THREE.Color() },
  uGroundLight: { value: new THREE.Color() },
  uAO: { value: 1 },
  uHaze: { value: new THREE.Color() },                 // what the distance fades into: flat water
};

export function refreshLight() {
  const { sunDirection, sunHeight, sunColor, sunIntensity, skyColor, groundColor, skyIntensity, aoIntensity } = CONFIG.light;
  const a = THREE.MathUtils.degToRad(sunDirection), e = THREE.MathUtils.degToRad(sunHeight);
  const sun = LIGHT.uSunDir.value.set(Math.cos(e) * Math.sin(a), Math.sin(e), -Math.cos(e) * Math.cos(a));
  LIGHT.uSunLight.value.set(sunColor).multiplyScalar(sunIntensity);
  LIGHT.uSkyLight.value.set(skyColor).multiplyScalar(skyIntensity);
  LIGHT.uGroundLight.value.set(groundColor).multiplyScalar(skyIntensity);
  LIGHT.uAO.value = aoIntensity;
  LIGHT.uHaze.value.copy(LIGHT.uSunLight.value).multiplyScalar(Math.max(sun.y, 0)).add(LIGHT.uSkyLight.value).multiply(new THREE.Color(CONFIG.water.color));
}

export const LIGHT_GLSL = /* glsl */ `
  uniform vec3 uSunDir, uSunLight, uSkyLight, uGroundLight, uHaze;
  uniform float uAO;
  ${SHADOW_GLSL}
  float openness(float sky) { return pow(clamp(sky, 0.0, 1.0), uAO); }
  // sky: how much of the sky the point sees, 0-1; sun: how much of the sun reaches it
  vec3 lit(vec3 albedo, vec3 n, float sky, float sun) {
    return albedo * (mix(uGroundLight, uSkyLight, 0.5 * n.y + 0.5) * openness(sky) + uSunLight * (max(dot(n, uSunDir), 0.0) * sun));
  }`;

/** How much of a point shows through the haze: less with distance, none at the edge of the map */
export const FADE_GLSL = /* glsl */ `
  uniform float uZoomDistance;
  uniform float uFog;
  uniform vec2 uEdgeFade;
  float fadeAt(vec3 world) {
    float d = uFog * distance(cameraPosition, world) / uZoomDistance;
    return exp(-d * d) * (1.0 - smoothstep(uEdgeFade.x, uEdgeFade.y, length(world.xz)));
  }`;
