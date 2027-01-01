// The arcs of one hour: one instanced ribbon per pair of stations, curved in the vertex shader.
// The hour's file goes to the GPU as it is (4 x Uint16 per pair, busiest first), so changing
// hour is one small upload and hiding quiet arcs only lowers the instance count.
//
// Colour: each direction's is its destination's borough, mixed by the riders going each way.
// A borough switched off in the legend takes its direction out; an arc goes when both are out.
//
// Blending 60,000 long overlapping lines is the most expensive thing on the map, so no frame
// draws them all. Each draws a random part of them, within a budget: an arc fainter than a
// floor is drawn only some of the time, as bright as the floor, so on average it gives the same
// light. Each frame takes the next part, and staticPass.js averages them once the view is still.
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { SHARED, CLASS_COLOR, RIBBON_VERTEX, RIBBON_FRAGMENT, strokesOf, strokeUniforms, syncMeshes } from './symbolDraw.js';
import { ARC_GLSL } from './arcShape.js';
import { countPairs } from './data.js';

const SEGMENTS = 24;

const ribbon = (() => {
  const pos = [], idx = [];
  for (let i = 0; i <= SEGMENTS; i++) pos.push(i / SEGMENTS, -1, i / SEGMENTS, 1);
  for (let i = 0; i < SEGMENTS; i++) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 2, 2 * i + 1, 2 * i + 3);
  return { position: new THREE.BufferAttribute(new Float32Array(pos), 2), index: new THREE.BufferAttribute(new Uint16Array(idx), 1) };
})();

export function createArcs(pairs, stationTexture, riderStep, selected = false) {
  const group = Object.assign(new THREE.Group(), { userData: { order: 10 } });
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', ribbon.position);
  geometry.setIndex(ribbon.index);
  geometry.setAttribute('pair', new THREE.InstancedBufferAttribute(pairs, 4));
  const fade = { value: 0 };                 // 0–1, set by main.js during transitions
  const look = { uFullRiders: { value: 1 }, uCurve: { value: 1 }, uFloor: { value: 1e-6 }, uSample: { value: 0 } };
  let light = new Float64Array(1);           // running total of the arcs' brightness, busiest first

  // Part of the arcs' brightness left with some boroughs switched off, so the budget goes to those
  const classOf = (i) => stationTexture.image.data[i * 4 + 2];
  let share = 1, shareFor = null;
  function shownShare() {
    const on = SHARED.uClassOn.value.map((v) => v > 0), key = `${on} ${light.length}`;
    if (key === shareFor) return share;
    shareFor = key;
    let sum = 0;
    for (let i = 0; i < light.length - 1; i++) {
      const k = i * 4;
      if ((pairs[k + 3] && on[classOf(pairs[k])]) || (pairs[k + 2] && on[classOf(pairs[k + 1])])) sum += light[i + 1] - light[i];
    }
    share = light.at(-1) > 0 ? Math.max(sum / light.at(-1), 1e-3) : 1;
    return share;
  }

  const make = (stroke) => new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: CONFIG.arcs.blend === 'additive' ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: { ...SHARED, ...strokeUniforms(stroke), ...look, uFade: fade, uByClass: { value: stroke.color === CLASS_COLOR },  uStations: { value: stationTexture }, uRiderStep: { value: riderStep } },
    vertexShader: /* glsl */ `
      attribute vec4 pair;       // station a, station b, riders a to b, riders b to a
      uniform float uRiderStep;
      uniform float uFullRiders;
      uniform float uCurve;
      uniform float uFloor;
      uniform float uSample;
      uniform vec3 uColor;
      uniform bool uByClass;
      uniform vec3 uClassColor[8];
      uniform float uClassOn[8];
      varying float vRiders;
      varying vec3 vColor;
      ${RIBBON_VERTEX}
      ${ARC_GLSL}
      void main() {
        vec3 a = stationAt(pair.x), b = stationAt(pair.y);
        int classA = int(stationClass(pair.x) + 0.5), classB = int(stationClass(pair.y) + 0.5);
        float onA = pair.w > 0.0 ? uClassOn[classA] : 0.0, onB = pair.z > 0.0 ? uClassOn[classB] : 0.0;
        float toA = pair.w * onA, toB = pair.z * onB;      // riders going to a, to b
        if (toA + toB <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        vColor = uByClass ? mix(uClassColor[classB], uClassColor[classA], toA / (toA + toB)) : uColor;
        float t = position.x, t0 = max(t - 0.02, 0.0), t1 = min(t + 0.02, 1.0);
        mat4 m = projectionMatrix * viewMatrix;
        vRiders = pow(min((toA + toB) * uRiderStep / uFullRiders, 1.0), uCurve) * max(onA, onB);
        // Drawn this time? Each arc takes even turns, starting at random
        uint h = uint(gl_InstanceID) * 2654435761u;
        h = (h ^ (h >> 15)) * 2246822519u;
        float turn = fract(float(h >> 8) / 16777216.0 + uSample * 0.61803399);
        if (turn * uFloor >= vRiders) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        vRiders = max(vRiders, uFloor);
        gl_Position = ribbon(m * vec4(arcPoint(a, b, t), 1.0), m * vec4(arcPoint(a, b, t0), 1.0),
          m * vec4(arcPoint(a, b, t1), 1.0), position.y, t * distance(a.xy, b.xy));
      }`,
    fragmentShader: /* glsl */ `
      uniform float uFade;
      varying float vRiders;
      varying vec3 vColor;
      ${RIBBON_FRAGMENT}
      void main() { gl_FragColor = vec4(vColor, strokeAlpha() * vRiders * uFade); }`,
  }));

  return {
    group,
    fade,
    get drawn() { return geometry.instanceCount; },
    refresh() {
      look.uFullRiders.value = Math.max(CONFIG.arcs.fullRiders, 0.01);
      look.uCurve.value = CONFIG.arcs.opacityCurve;
      const count = countPairs(pairs, riderStep, selected ? 0 : CONFIG.arcs.minRiders);
      geometry.instanceCount = count;
      light = new Float64Array(count + 1);
      for (let i = 0; i < count; i++) {
        light[i + 1] = light[i] + Math.min((pairs[i * 4 + 2] + pairs[i * 4 + 3]) * riderStep / look.uFullRiders.value, 1) ** look.uCurve.value;
      }
      syncMeshes(group, strokesOf({ ...CONFIG.arcs, color: CLASS_COLOR, ...(selected && { opacity: CONFIG.arcs.selectedOpacity }) }), make);
    },
    /** Choose the arcs for one draw: about budget of them, a different part for each sample */
    sample(budget, n) {
      budget /= shownShare();
      look.uSample.value = n;
      const count = light.length - 1;
      let lo = 1e-6, hi = Math.max(1, light[count] / budget);   // above 1 when most arcs are at full brightness
      if (count > budget) {
        // The floor at which (arcs brighter than it) + (the rest's light / floor) fits the budget
        for (let i = 0; i < 20; i++) {
          const mid = (lo + hi) / 2;
          let a = 0, b = count;
          while (a < b) { const m = (a + b) >> 1; if (light[m + 1] - light[m] >= mid) a = m + 1; else b = m; }
          if (a + (light[count] - light[a]) / mid > budget) lo = mid; else hi = mid;
        }
        lo = hi;
      }
      look.uFloor.value = lo;
    },
    dispose() {
      // The ribbon's own attributes are shared between hours: take them off first
      geometry.deleteAttribute('position');
      geometry.setIndex(null);
      geometry.dispose();
      for (const m of group.children) m.material.dispose();
      group.removeFromParent();
    },
  };
}
