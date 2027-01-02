// Two columns per station: departures and arrivals in the hour. One instanced box per class;
// heights ease from the last hour's values to the new ones in the vertex shader. They stand in the
// same sun, sky, shadows and haze as the buildings, and cast shadows of their own (shadows.js).
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { effective } from './resolve.js';
import { SHARED, DIM_VERTEX, DIM_FRAGMENT, FILL_FRAGMENT, fillsOf, strokesOf, fillUniforms } from './symbolDraw.js';
import { LIGHT, LIGHT_GLSL, FADE_GLSL } from './lighting.js';
import { GROUND } from './groundMaps.js';

const MAX_STROKES = 4;
const styleOf = (cls) => {
  const v = (prop) => effective([CONFIG.stations, cls], prop);
  return { color: v('color'), opacity: v('opacity'), symbol: v('symbol') };
};

// Where a column's corner stands; w is its width
const PLACE = /* glsl */ `
  attribute vec3 xz;
  attribute float from, to;
  uniform float uTerrain, uMpp, uMix, uGrow, uMaxHeight, uSqrt, uColWidth, uMinPx, uGap, uSide;
  vec3 place(out float w, out float h) {
    float v = mix(from, to, uMix);
    h = (uSqrt > 0.5 ? sqrt(v) : v) * uMaxHeight * uGrow;
    w = h > 0.0 ? max(uColWidth, uMinPx * uMpp) * smoothstep(0.0, 0.15, uGrow) : 0.0;   // thin as it breaks the ground
    return vec3(position.x * w + uSide * w * (0.5 + uGap * 0.5) + xz.x, xz.z * uTerrain + position.y * h, position.z * w + xz.y);
  }`;

export function createColumns(stations, maxRiders) {
  const n = stations.length;
  const group = new THREE.Group(), casts = new THREE.Group();   // casts: what throws their shadows
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const xz = new THREE.InstancedBufferAttribute(new Float32Array(stations.flatMap((s) => [s.x, s.z, s.y ?? 0])), 3);   // and the ground's height
  const look = {
    uMix: { value: 1 }, uGrow: { value: 1 }, uMaxHeight: { value: 1 }, uSqrt: { value: 0 },
    uColWidth: { value: 1 }, uMinPx: { value: 1 }, uGap: { value: 0 }, uLit: { value: 1 },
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
      uniforms: { ...SHARED, ...LIGHT, ...GROUND, ...look, uSide: { value: side ? 1 : -1 } },
      vertexShader: /* glsl */ `
        uniform vec3 uCityBox;
        uniform sampler2D uSky;
        varying vec2 vUv;
        varying vec2 vSizePx;
        varying vec3 vWorld, vNormal;
        varying float vSky, vDim;
        ${PLACE}
        ${DIM_VERTEX}
        void main() {
          vDim = dimOf(gl_InstanceID);
          float w, h;
          vec3 p = place(w, h);
          vUv = uv;
          vSizePx = vec2(w, abs(normal.y) > 0.5 ? w : h) / uMpp;
          vWorld = p;
          vNormal = normal;
          vSky = textureLod(uSky, (xz.xy - uCityBox.xy) / uCityBox.z, 0.0).r;   // from the street
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec4 uEdgeColor[${MAX_STROKES}];
        uniform vec4 uEdge[${MAX_STROKES}];       // width px, dash on, dash off
        uniform int uEdgeCount;
        varying vec2 vUv;
        varying vec2 vSizePx;
        varying vec3 vWorld, vNormal;
        varying float vSky, vDim;
        uniform float uLit, uMpp;
        ${LIGHT_GLSL}
        ${FADE_GLSL}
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
          vec3 plain = dimmed(c.rgb, vDim), n = normalize(vNormal);
          // Like the buildings' walls: as dark as the street at the foot, clear of the roofs higher up
          float up = vUv.y * vSizePx.y * uMpp;
          float sky = n.y > 0.5 ? 1.0 : mix(vSky, 1.0, clamp(up / 60.0, 0.0, 1.0));
          vec3 shown = mix(plain, lit(plain, n, sky, sunReach(vWorld, n, openness(sky), 1.0)), uLit);
          gl_FragColor = vec4(mix(uHaze, shown, mix(1.0, fadeAt(vWorld), uLit)), c.a);
        }`,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 20;
    group.add(mesh);
    const cast = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      uniforms: material.uniforms,
      vertexShader: `${PLACE} void main() { float w, h; gl_Position = projectionMatrix * viewMatrix * vec4(place(w, h), 1.0); }`,
      fragmentShader: 'void main() {}',
      colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
    }));
    cast.frustumCulled = false;
    cast.layers.mask = 0b110;      // in both shadow maps
    casts.add(cast);
    return { cls, from, to, mesh, cast, material };
  });

  return {
    group,
    casts,
    /** Before the shadow maps are drawn: 0–1, how much the columns' shadows show */
    castShadows() {
      const on = group.visible && CONFIG.stations.shadow && CONFIG.stations.opacity > 0;
      casts.visible = on;
      for (const { mesh, cast } of columns) cast.visible = mesh.visible;
      return on ? Math.min(1, look.uGrow.value * 10) : 0;
    },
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
      look.uLit.value = c.light;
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
    /** px, from a station to the outer side of its columns, at the centre of the view */
    halfWidth: () => Math.max(CONFIG.stations.width / SHARED.uMpp.value, CONFIG.stations.minWidth) * (1 + CONFIG.stations.gap / 2),
    /** A class's mesh, to show and hide it */
    meshOf: (cls) => columns.find((c) => c.cls === cls)?.mesh,
    /** The column drawn at a point (CSS px): { cls, station }, or null */
    pick(x, y, camera, width, height) {
      const p = new THREE.Vector3();
      const w = Math.max(CONFIG.stations.width, CONFIG.stations.minWidth * SHARED.uMpp.value);
      let best = null, near = Infinity;
      const ahead = camera.getWorldDirection(new THREE.Vector3());
      if (!group.visible || look.uGrow.value <= 0) return null;
      columns.forEach(({ cls, to, mesh }, side) => {
        if (!mesh.visible) return;
        for (let i = 0; i < n; i++) {
          const cx = xz.array[i * 3] + (side ? 1 : -1) * w * (0.5 + CONFIG.stations.gap / 2), cz = xz.array[i * 3 + 1], foot = xz.array[i * 3 + 2] * SHARED.uTerrain.value;
          const h = (look.uSqrt.value ? Math.sqrt(to.array[i]) : to.array[i]) * CONFIG.stations.maxHeight * look.uGrow.value;
          // A tall column can reach up past the camera: only the part in front of it is on the screen
          const depth = p.set(cx, foot, cz).sub(camera.position).dot(ahead) - camera.near;
          const top = ahead.y < 0 ? Math.min(h, (depth / -ahead.y) * 0.999) : h;
          const at = (ax, ay) => { p.set(ax, ay, cz).project(camera); return [(p.x * 0.5 + 0.5) * width, (0.5 - p.y * 0.5) * height, p.z]; };
          const [x0, y0, z0] = at(cx, foot), [x1, y1] = at(cx, foot + top);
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
