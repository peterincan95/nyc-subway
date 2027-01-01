// Draws layered symbols (symbol.js) in shaders: a symbol's strokes as ribbons (lines with a
// width in px) and its fills, hatches and gradients on a surface. A layer without a symbol
// gets one plain stroke or fill.
import * as THREE from 'three';
import { strokeLayers, fillLayers, gradientGeometry } from './symbol.js';
import { WAVE_GLSL } from './effects.js';

// Uniforms every layer shares, updated once per frame or on resize (main.js)
export const SHARED = {
  uViewport: { value: new THREE.Vector2(1, 1) },   // CSS px
  uMpp: { value: 1 },                              // m per CSS px at the centre of the view
  uZoomDistance: { value: 1 },
  uFog: { value: 0 },
  uEdgeFade: { value: new THREE.Vector2(1, 2) },
  uArcHeight: { value: 0 },
  uTerrain: { value: 1 },                          // vertical exaggeration of the ground
  uClassColor: { value: Array.from({ length: 8 }, () => new THREE.Vector3(1, 1, 1)) },   // by borough, linear
  uSelect: { value: new THREE.Vector2(-1, -1) },   // the station selected before and now, -1 for none
  uSelectMix: { value: 1 },                        // 0–1 from the one to the other
  uDim: { value: new THREE.Vector2(1, 1) },        // saturation and brightness of stations not selected
  uClassOn: { value: new Array(8).fill(1) },       // 0–1, boroughs switched on in the legend
};

// How dimmed a station is, 0–1: all but the selected one are
export const DIM_VERTEX = /* glsl */ `
  uniform vec2 uSelect;
  uniform float uSelectMix;
  float dimOf(int station) {
    vec2 other = vec2(greaterThan(abs(uSelect - float(station)), vec2(0.5))) * step(-0.5, uSelect);
    return mix(other.x, other.y, uSelectMix);
  }`;
export const DIM_FRAGMENT = /* glsl */ `
  uniform vec2 uDim;
  vec3 dimmed(vec3 c, float amount) {
    vec3 grey = vec3(dot(c, vec3(0.2126, 0.7152, 0.0722)));
    return mix(c, mix(grey, c, uDim.x) * uDim.y, amount);
  }`;

// Given to a symbol as its class colour, to find the strokes that should take the borough's
export const CLASS_COLOR = '#010203';

const hasLayers = (symbol, type) => symbol?.layers?.some((l) => l.type === type);
const MAX_DASH = 8;

/** The strokes to draw for a layer, bottom first */
export const strokesOf = (style, geometry = 'line') => (style.symbol
  ? strokeLayers(style.symbol, { color: style.color, opacity: style.opacity, geometry })
  : geometry === 'line' ? [{ color: style.color, opacity: style.opacity ?? 1, width: style.width, offsetX: 0, offsetY: 0 }] : []);

/** The fills to draw for a layer, bottom first */
export const fillsOf = (style) => (style.symbol && (hasLayers(style.symbol, 'fill') || hasLayers(style.symbol, 'stroke'))
  ? fillLayers(style.symbol, { color: style.color, opacity: style.opacity })
  : [{ color: style.color, opacity: style.opacity ?? 1 }]);

// ---------------------------------------------------------------- strokes

export const RIBBON_VERTEX = /* glsl */ `
  uniform vec2 uViewport;
  uniform float uMpp;
  uniform float uWidth;
  uniform vec2 uOffset;
  uniform vec4 uWave;          // amplitude, period, seed, sine
  varying float vAcross;       // px from the line's centre
  varying float vAlong;        // px along the line
  ${WAVE_GLSL}
  // p: this vertex in clip space; q0 -> q1: the line's direction there; side: -1 or 1; along: m
  vec4 ribbon(vec4 p, vec4 q0, vec4 q1, float side, float along) {
    vec2 d = (q1.xy * q0.w - q0.xy * q1.w) * uViewport;
    float l = length(d);
    d = l > 1e-9 ? d / l : vec2(1.0, 0.0);
    vec2 n = vec2(-d.y, d.x);
    vAlong = along / uMpp;
    vAcross = side * (max(uWidth, 1.0) * 0.5 + 0.5);
    vec2 move = n * (vAcross + waveAt(vAlong, uWave.x, uWave.y, uWave.z, uWave.w)) + uOffset;
    p.xy += move * 2.0 / uViewport * p.w;
    return p;
  }`;

export const RIBBON_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uWidth;
  uniform float uDash[${MAX_DASH}];
  uniform int uDashCount;
  uniform float uDashTotal;
  varying float vAcross;
  varying float vAlong;
  // Coverage of the stroke here: soft edges one px wide, thinner than 1 px fades instead, dashes
  float strokeAlpha() {
    float a = clamp(max(uWidth, 1.0) * 0.5 + 0.5 - abs(vAcross), 0.0, 1.0) * min(uWidth, 1.0) * uOpacity;
    if (uDashCount > 0) {
      float s = mod(vAlong, uDashTotal), on = 0.0;
      for (int i = 0; i < ${MAX_DASH}; i++) {
        if (i >= uDashCount) break;
        if (s < uDash[i]) { on = i % 2 == 0 ? 1.0 : 0.0; break; }
        s -= uDash[i];
      }
      a *= on;
    }
    return a;
  }`;

export function strokeUniforms(s) {
  let dash = (s.dash ?? []).slice(0, MAX_DASH);
  if (dash.length % 2) dash = [...dash, ...dash].slice(0, MAX_DASH);
  const total = dash.reduce((a, b) => a + b, 0);
  return {
    uColor: { value: new THREE.Color(s.color) },
    uOpacity: { value: s.opacity },
    uWidth: { value: s.width },
    uOffset: { value: new THREE.Vector2(s.offsetX, s.offsetY) },
    uWave: { value: new THREE.Vector4(s.wave?.amplitude ?? 0, s.wave?.period ?? 40, s.wave?.seed ?? 1, s.wave?.shape === 'sine' ? 1 : 0) },
    uDash: { value: [...dash, ...Array(MAX_DASH).fill(0)].slice(0, MAX_DASH) },
    uDashCount: { value: total > 0 ? dash.length : 0 },
    uDashTotal: { value: total || 1 },
  };
}

// ---------------------------------------------------------------- fills

const MAX_FILLS = 4, MAX_STOPS = 4;

export const FILL_FRAGMENT = /* glsl */ `
  uniform int uFillCount;
  uniform vec4 uFillColor[${MAX_FILLS}];
  uniform vec4 uFillHatch[${MAX_FILLS}];     // cos, sin of the angle, spacing px, width px (spacing 0: none)
  uniform vec2 uFillDonut[${MAX_FILLS}];     // width px (0: none), softness
  uniform vec4 uGradLine[${MAX_FILLS}];      // start and end, 0–1 in the box; radial: centre, radius, -1
  uniform int uGradCount[${MAX_FILLS}];
  uniform vec4 uGradColor[${MAX_FILLS * MAX_STOPS}];
  uniform float uGradAt[${MAX_FILLS * MAX_STOPS}];
  // px: where we are, for hatches; uv: 0–1 in the surface's box (v up); edge: px to its outline
  vec4 symbolFill(vec2 px, vec2 uv, float edge) {
    vec3 rgb = vec3(0.0);
    float a = 0.0;
    for (int i = 0; i < ${MAX_FILLS}; i++) {
      if (i >= uFillCount) break;
      vec4 c = uFillColor[i];
      if (uGradCount[i] > 0) {
        vec4 g = uGradLine[i];
        vec2 dir = g.zw - g.xy;
        float t = g.w < -0.5 ? length(uv - g.xy) / g.z : dot(uv - g.xy, dir) / dot(dir, dir);
        vec4 s = uGradColor[i * ${MAX_STOPS}];
        for (int k = 1; k < uGradCount[i]; k++) {
          float a0 = uGradAt[i * ${MAX_STOPS} + k - 1], a1 = uGradAt[i * ${MAX_STOPS} + k];
          s = mix(s, uGradColor[i * ${MAX_STOPS} + k], clamp((t - a0) / max(a1 - a0, 1e-5), 0.0, 1.0));
        }
        c = vec4(s.rgb, s.a * c.a);
      }
      vec4 h = uFillHatch[i];
      if (h.z > 0.0) {
        float v = dot(px, vec2(-h.y, h.x));
        float d = abs(mod(v + h.z * 0.5, h.z) - h.z * 0.5);
        c.a *= clamp(h.w * 0.5 + 0.5 - d, 0.0, 1.0);
      }
      vec2 dn = uFillDonut[i];
      if (dn.x > 0.0) c.a *= 1.0 - smoothstep(dn.x * (1.0 - dn.y), dn.x + 1e-3, edge);
      rgb = mix(rgb, c.rgb, c.a);
      a = a + c.a * (1.0 - a);
    }
    return vec4(a > 0.0 ? rgb / a : rgb, a);
  }`;

export function fillUniforms(fills) {
  const list = fills.slice(-MAX_FILLS);
  const pad = (n, make) => Array.from({ length: n }, (_, i) => make(i));
  const col = (hex, o) => { const c = new THREE.Color(hex); return new THREE.Vector4(c.r, c.g, c.b, o); };
  const grads = list.map((f) => f.gradient);
  return {
    uFillCount: { value: list.length },
    uFillColor: { value: pad(MAX_FILLS, (i) => (list[i] ? col(list[i].color, list[i].opacity) : new THREE.Vector4())) },
    uFillHatch: {
      value: pad(MAX_FILLS, (i) => {
        const h = list[i]?.hatch;
        if (!h) return new THREE.Vector4();
        const a = THREE.MathUtils.degToRad(h.angle ?? 45);
        return new THREE.Vector4(Math.cos(a), Math.sin(a), Math.max(1, h.spacing ?? 6), h.width ?? 1);
      }),
    },
    uFillDonut: { value: pad(MAX_FILLS, (i) => new THREE.Vector2(list[i]?.donut?.width ?? 0, list[i]?.donut?.softness ?? 0)) },
    uGradLine: {
      value: pad(MAX_FILLS, (i) => {
        if (!grads[i]) return new THREE.Vector4();
        const g = gradientGeometry(grads[i], [0, 0, 1, 1]);   // y down
        return grads[i].type === 'radial' ? new THREE.Vector4(g.cx, g.cy, g.r, -1) : new THREE.Vector4(g.x0, 1 - g.y0, g.x1, 1 - g.y1);
      }),
    },
    uGradCount: { value: pad(MAX_FILLS, (i) => grads[i]?.stops.length ?? 0) },
    uGradColor: {
      value: pad(MAX_FILLS * MAX_STOPS, (n) => {
        const s = grads[Math.floor(n / MAX_STOPS)]?.stops[n % MAX_STOPS];
        return s ? col(s[1], s[2]) : new THREE.Vector4();
      }),
    },
    uGradAt: { value: pad(MAX_FILLS * MAX_STOPS, (n) => grads[Math.floor(n / MAX_STOPS)]?.stops[n % MAX_STOPS]?.[0] ?? 0) },
  };
}

// Positions are worked out in the shaders, so three.js can't measure these geometries itself
export const EVERYWHERE = new THREE.Sphere(new THREE.Vector3(), 1e6);

/** Keeps one mesh per stroke (or fill) in a group; make(item) builds one. Order: bottom first. */
export function syncMeshes(group, items, make) {
  for (const m of [...group.children]) { group.remove(m); m.material.dispose(); }
  items.forEach((item, i) => {
    const mesh = make(item);
    mesh.renderOrder = group.userData.order + i * 0.01;
    mesh.frustumCulled = false;
    mesh.geometry.boundingSphere = EVERYWHERE;
    group.add(mesh);
  });
}
