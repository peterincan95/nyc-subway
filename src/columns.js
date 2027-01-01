// Two columns per station: departures and arrivals in the hour. One instanced box per class;
// heights ease from the last hour's values to the new ones in the vertex shader.
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { effective } from './resolve.js';
import { SHARED, DIM_VERTEX, DIM_FRAGMENT, FILL_FRAGMENT, fillsOf, strokesOf, fillUniforms } from './symbolDraw.js';

const MAX_STROKES = 4;
const styleOf = (cls) => {
  const v = (prop) => effective([CONFIG.stations, cls], prop);
  return { color: v('color'), opacity: v('opacity'), symbol: v('symbol') };
};

export function createColumns(stations, maxRiders) {
  const n = stations.length;
  const group = new THREE.Group();
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const xz = new THREE.InstancedBufferAttribute(new Float32Array(stations.flatMap((s) => [s.x, s.z, s.y ?? 0])), 3);   // and the ground's height
  const look = {
    uMix: { value: 1 }, uGrow: { value: 1 }, uMaxHeight: { value: 1 }, uSqrt: { value: 0 },
    uColWidth: { value: 1 }, uMinPx: { value: 1 }, uGap: { value: 0 }, uShade: { value: 1 },
  };

  const columns = CONFIG.stations.classes.map((cls, side) => {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = box.index;
    geometry.attributes = { ...box.attributes };
    const from = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
    const to = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
    geometry.setAttribute('xz', xz).setAttribute('from', from).setAttribute('to', to);
    geometry.instanceCount = n;
    const material = new THREE.ShaderMaterial({
      transparent: true,
      uniforms: { ...SHARED, ...look, uSide: { value: side ? 1 : -1 } },
      vertexShader: /* glsl */ `
        attribute vec3 xz;
        attribute float from, to;
        uniform float uTerrain, uMpp, uMix, uGrow, uMaxHeight, uSqrt, uColWidth, uMinPx, uGap, uShade, uSide;
        varying vec2 vUv;
        varying vec2 vSizePx;
        varying float vLight, vDim;
        ${DIM_VERTEX}
        void main() {
          vDim = dimOf(gl_InstanceID);
          float v = mix(from, to, uMix);
          float h = (uSqrt > 0.5 ? sqrt(v) : v) * uMaxHeight * uGrow;
          float w = h > 0.0 ? max(uColWidth, uMinPx * uMpp) * smoothstep(0.0, 0.15, uGrow) : 0.0;   // thin as it breaks the ground
          vec3 p = vec3(position.x * w + uSide * w * (0.5 + uGap * 0.5) + xz.x, xz.z * uTerrain + position.y * h, position.z * w + xz.y);
          vUv = uv;
          vSizePx = vec2(w, abs(normal.y) > 0.5 ? w : h) / uMpp;
          vLight = normal.y > 0.5 ? 1.0 : mix(uShade, 1.0, 0.35 + 0.35 * dot(normal.xz, vec2(-0.6, 0.8)));
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec4 uEdgeColor[${MAX_STROKES}];
        uniform vec4 uEdge[${MAX_STROKES}];       // width px, dash on, dash off
        uniform int uEdgeCount;
        varying vec2 vUv;
        varying vec2 vSizePx;
        varying float vLight, vDim;
        ${DIM_FRAGMENT}
        ${FILL_FRAGMENT}
        void main() {
          // px on screen to the nearest edge of this face
          vec2 e = min(vUv, 1.0 - vUv) / max(fwidth(vUv), vec2(1e-6));
          float edge = min(e.x, e.y);
          vec4 c = symbolFill(vUv * vSizePx, vUv, edge);
          for (int i = 0; i < ${MAX_STROKES}; i++) {
            if (i >= uEdgeCount) break;
            float a = uEdgeColor[i].a * clamp(uEdge[i].x * 0.5 + 0.5 - edge, 0.0, 1.0);
            float along = e.x < e.y ? vUv.y * vSizePx.y : vUv.x * vSizePx.x;
            if (uEdge[i].y > 0.0 && mod(along, uEdge[i].y + uEdge[i].z) > uEdge[i].y) a = 0.0;
            c = vec4(mix(c.rgb, uEdgeColor[i].rgb, a), a + c.a * (1.0 - a));
          }
          if (c.a < 0.003) discard;
          gl_FragColor = vec4(dimmed(c.rgb, vDim) * vLight, c.a);
        }`,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 20;
    group.add(mesh);
    return { cls, from, to, mesh, material };
  });

  return {
    group,
    mix: look.uMix,
    grow: look.uGrow,
    /** values: [departures, arrivals] per station; eases there from what's showing now */
    setValues(values) {
      const k = look.uMix.value;
      columns.forEach(({ from, to }, c) => {
        for (let i = 0; i < n; i++) {
          from.array[i] += (to.array[i] - from.array[i]) * k;
          to.array[i] = values[i * 2 + c] / maxRiders;
        }
        from.needsUpdate = to.needsUpdate = true;
      });
      look.uMix.value = 0;
    },
    refresh() {
      const c = CONFIG.stations;
      look.uMaxHeight.value = c.maxHeight;
      look.uSqrt.value = c.scale === 'sqrt' ? 1 : 0;
      look.uColWidth.value = c.width;
      look.uMinPx.value = c.minWidth;
      look.uGap.value = c.gap;
      look.uShade.value = c.sideShade;
      SHARED.uDim.value.set(c.dimSaturation, c.dimBrightness);   // the circles' too
      for (const { cls, material } of columns) {
        const style = styleOf(cls);
        const strokes = strokesOf(style, 'polygon').slice(-MAX_STROKES);
        const at = (i, make) => (strokes[i] ? make(strokes[i]) : new THREE.Vector4());
        Object.assign(material.uniforms, fillUniforms(fillsOf(style)), {
          uEdgeCount: { value: strokes.length },
          uEdgeColor: { value: Array.from({ length: MAX_STROKES }, (_, i) => at(i, (s) => { const k = new THREE.Color(s.color); return new THREE.Vector4(k.r, k.g, k.b, s.opacity); })) },
          uEdge: { value: Array.from({ length: MAX_STROKES }, (_, i) => at(i, (s) => new THREE.Vector4(s.width, s.dash?.[0] ?? 0, s.dash?.[1] ?? s.dash?.[0] ?? 0, 0))) },
        });
        // See-through columns mustn't hide the ones behind them
        material.depthWrite = (style.opacity ?? 1) >= 1;
      }
    },
    /** A class's mesh, to show and hide it */
    meshOf: (cls) => columns.find((c) => c.cls === cls)?.mesh,
    /** The column drawn at a point (CSS px): { cls, station }, or null */
    pick(x, y, camera, width, height) {
      const p = new THREE.Vector3();
      const w = Math.max(CONFIG.stations.width, CONFIG.stations.minWidth * SHARED.uMpp.value);
      let best = null, near = Infinity;
      if (!group.visible || look.uGrow.value <= 0) return null;
      columns.forEach(({ cls, to, mesh }, side) => {
        if (!mesh.visible) return;
        for (let i = 0; i < n; i++) {
          const cx = xz.array[i * 3] + (side ? 1 : -1) * w * (0.5 + CONFIG.stations.gap / 2), cz = xz.array[i * 3 + 1], foot = xz.array[i * 3 + 2] * SHARED.uTerrain.value;
          const h = (look.uSqrt.value ? Math.sqrt(to.array[i]) : to.array[i]) * CONFIG.stations.maxHeight * look.uGrow.value;
          const at = (ax, ay) => { p.set(ax, ay, cz).project(camera); return [(p.x * 0.5 + 0.5) * width, (0.5 - p.y * 0.5) * height, p.z]; };
          const [x0, y0, z0] = at(cx, foot), [x1, y1] = at(cx, foot + h);
          if (z0 > 1 || z0 >= near) continue;
          const dx = x1 - x0, dy = y1 - y0;
          const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy || 1)));
          const reach = Math.max(4, (Math.abs(at(cx + w / 2, foot)[0] - x0)) + 2);
          if (Math.hypot(x0 + dx * t - x, y0 + dy * t - y) <= reach) { best = { cls, station: i }; near = z0; }
        }
      });
      return best;
    },
  };
}
