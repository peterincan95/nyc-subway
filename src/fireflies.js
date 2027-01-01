// The points of light of one hour. Each is 4 x Uint16 (from, to, start, size variation) and
// moves in the vertex shader, so the CPU does nothing per frame however many there are.
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { SHARED, EVERYWHERE } from './symbolDraw.js';
import { ARC_GLSL, STEPS, arcLengthTable } from './arcShape.js';
import { drawMarkers, markerExtent } from './symbol.js';
import { ICONS } from './icons.js';
import { countPairs } from './data.js';

// Repeatable random number, 0–1, for a pair and a counter: a pair keeps its dots between redraws
function rand(a, b, k) {
  let h = Math.imul(a + 1, 73856093) ^ Math.imul(b + 1, 19349663) ^ Math.imul(k + 1, 83492791);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Fireflies for the hour's pairs with at least minRiders. Part dots are rounded at random, so the total stays right. */
export function makeDots(pairs, riderStep, ridersPerDot, minRiders) {
  const k = riderStep / Math.max(ridersPerDot, 0.1);
  const n = countPairs(pairs, riderStep, minRiders);
  const counts = new Uint16Array(n * 2);
  let total = 0;
  for (let i = 0; i < n; i++) {
    const a = pairs[i * 4], b = pairs[i * 4 + 1];
    for (let way = 0; way < 2; way++) {
      const c = Math.floor(pairs[i * 4 + 2 + way] * k + (way ? rand(b, a, 0) : rand(a, b, 0)));
      counts[i * 2 + way] = c;
      total += c;
    }
  }
  const out = new Uint16Array(total * 4);
  let o = 0;
  for (let i = 0; i < n; i++) {
    for (let way = 0; way < 2; way++) {
      const from = pairs[i * 4 + way], to = pairs[i * 4 + 1 - way], c = counts[i * 2 + way];
      for (let j = 0; j < c; j++) {
        out[o++] = from;
        out[o++] = to;
        out[o++] = ((j + rand(from, to, 2 * j + 1)) / c) * 65535;   // spread along the arc, unevenly
        out[o++] = rand(from, to, 2 * j + 2) * 65535;
      }
    }
  }
  return out;
}

// What all hours share: the sprite, the clock and the look
const sprite = new THREE.CanvasTexture(document.createElement('canvas'));
sprite.premultiplyAlpha = true;
sprite.generateMipmaps = true;
sprite.minFilter = THREE.LinearMipmapLinearFilter;
const look = {
  uSprite: { value: sprite },
  uTime: { value: 0 },
  uSize: { value: 1 },          // px, the whole sprite
  uOpacity: { value: 1 },
  uSpeed: { value: 1 },
  uEndFade: { value: 1 },
  uPerspective: { value: 1 },
  uLength: { value: 1 },
  uAlong: { value: new Array(STEPS + 1).fill(0) },
  uPixelRatio: { value: 1 },
};
export const fireflyLook = look;

const SPRITE_PX = 128;
let spriteSize = 1;
export function refreshFireflyLook() {
  const c = CONFIG.fireflies;
  const canvas = sprite.image;
  canvas.width = canvas.height = SPRITE_PX;
  const ctx = canvas.getContext('2d');
  ctx.translate(SPRITE_PX / 2, SPRITE_PX / 2);
  if (c.symbol?.layers?.length) {
    spriteSize = markerExtent(c.symbol, c.size) * 2 + 2;
    ctx.scale(SPRITE_PX / spriteSize, SPRITE_PX / spriteSize);
    drawMarkers(ctx, c.symbol, { color: c.color, size: c.size, icons: ICONS });
  } else {
    const wide = Math.max(c.glow, 1.2);
    spriteSize = c.size * wide;
    const r = SPRITE_PX / 2;
    const disc = (color, radius, stops) => {
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
      const { r: cr, g: cg, b: cb } = new THREE.Color(color).getRGB({}, THREE.SRGBColorSpace);
      for (const [at, a] of stops) g.addColorStop(at, `rgba(${Math.round(cr * 255)},${Math.round(cg * 255)},${Math.round(cb * 255)},${a})`);
      ctx.fillStyle = g;
      ctx.fillRect(-r, -r, 2 * r, 2 * r);
    };
    const o = c.glowOpacity;
    disc(c.color, r, [[0, o], [0.25, o * 0.55], [0.5, o * 0.2], [0.75, o * 0.05], [1, 0]]);
    disc(c.coreColor, r / wide, [[0, 1], [0.6, 1], [1, 0]]);
  }
  sprite.needsUpdate = true;
  const arc = arcLengthTable();
  look.uAlong.value = arc.table;
  look.uLength.value = arc.length;
  look.uOpacity.value = c.opacity;
  look.uSpeed.value = c.speed;
  look.uEndFade.value = Math.max(c.endFade, 1);
  look.uPerspective.value = c.perspective;
}
/** tilt: 0 top-down … 1 tilted */
export function updateFireflies(dt, tilt) {
  look.uTime.value += dt;
  const c = CONFIG.fireflies;
  look.uSize.value = spriteSize * (c.overviewScale + (1 - c.overviewScale) * tilt);
}

export function createFireflies(pairs, stationTexture, riderStep) {
  const fade = { value: 0 };
  const geometry = new THREE.BufferGeometry();
  geometry.boundingSphere = EVERYWHERE;
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    // The sprite is premultiplied; adding it makes crossing lights brighter
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    uniforms: { ...SHARED, ...look, uFade: fade, uStations: { value: stationTexture } },
    vertexShader: /* glsl */ `
      uniform float uTime, uSize, uSpeed, uEndFade, uPerspective, uLength, uPixelRatio, uZoomDistance;
      uniform float uAlong[${STEPS + 1}];
      attribute vec4 dot4;
      varying float vLight;
      ${ARC_GLSL}
      void main() {
        // dot4: from, to, where it starts (0–1), variation (0–1)
        vec2 a = stationAt(dot4.x), b = stationAt(dot4.y);
        float len = max(distance(a, b) * uLength, 1.0);
        float s = fract(dot4.z / 65535.0 + uTime * uSpeed / len);
        float k = s * ${STEPS}.0;
        int i = min(int(k), ${STEPS - 1});
        float t = mix(uAlong[i], uAlong[i + 1], k - float(i));
        gl_Position = projectionMatrix * viewMatrix * vec4(arcPoint(a, b, t), 1.0);
        float ends = smoothstep(0.0, min(uEndFade, len * 0.25), min(s, 1.0 - s) * len);
        float depth = mix(1.0, clamp(uZoomDistance / max(gl_Position.w, 1.0), 0.2, 4.0), uPerspective);
        float size = uSize * uPixelRatio * depth * mix(0.8, 1.2, dot4.w / 65535.0);
        // Too small to draw at its size: draw it dimmer instead, so it doesn't flicker
        float shown = max(size, 2.0);
        vLight = ends * (size * size) / (shown * shown);
        gl_PointSize = shown;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uSprite;
      uniform float uOpacity, uFade;
      varying float vLight;
      void main() { gl_FragColor = texture2D(uSprite, gl_PointCoord) * (uOpacity * uFade * vLight); }`,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;

  let builtWith = null;
  return {
    points,
    fade,
    count: 0,
    refresh() {
      const { ridersPerDot } = CONFIG.fireflies, { minRiders } = CONFIG.arcs;
      if (builtWith === `${ridersPerDot} ${minRiders}`) return;
      builtWith = `${ridersPerDot} ${minRiders}`;
      const dots = makeDots(pairs, riderStep, ridersPerDot, minRiders);
      geometry.dispose();
      const attr = new THREE.BufferAttribute(dots, 4);
      geometry.setAttribute('dot4', attr);
      geometry.setAttribute('position', attr);
      this.count = dots.length / 4;
      geometry.setDrawRange(0, this.count);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      points.removeFromParent();
    },
  };
}
