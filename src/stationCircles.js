// Two concentric circles per station, departures and arrivals, for looking straight down in the
// stations view. The larger is drawn first, so the smaller always shows inside it. They shrink away as the camera tilts and the columns (columns.js)
// rise. Flat to the screen, sized in px, drawn as one instanced quad per circle.
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { EVERYWHERE, SHARED, DIM_VERTEX, DIM_FRAGMENT } from './symbolDraw.js';
import { drawMarkers, markerExtent } from './symbol.js';
import { ICONS } from './icons.js';

const SPRITE_PX = 256;
const SPRITE_SIZE = 100;           // px, the marker size a layered symbol is drawn at, then scaled

/** mix: uniform, 0–1 through a change of hour (the columns') */
export function createStationCircles(stations, maxRiders, mix) {
  const n = stations.length;
  const canvas = Object.assign(document.createElement('canvas'), { width: SPRITE_PX * 2, height: SPRITE_PX });
  const sprite = new THREE.CanvasTexture(canvas);
  sprite.premultiplyAlpha = true;
  sprite.colorSpace = THREE.SRGBColorSpace;
  sprite.generateMipmaps = true;
  sprite.minFilter = THREE.LinearMipmapLinearFilter;

  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  // Two instances per station share its values, [departures, arrivals]: first the larger, then the smaller
  const at = new Float32Array(stations.flatMap((s) => [s.x, s.y ?? 0, s.z]));
  const from = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2, false, 2);
  const to = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2, false, 2);
  geometry.setAttribute('at', new THREE.InstancedBufferAttribute(at, 3, false, 2));
  geometry.setAttribute('from', from).setAttribute('to', to);
  geometry.instanceCount = n * 2;
  geometry.boundingSphere = EVERYWHERE;

  const look = {
    uMix: mix,
    uMaxSize: { value: 1 }, uMinSize: { value: 0 }, uSqrt: { value: 1 },
    uScale: { value: 0 },          // × size: the zoom, and shrinking away
    uOn: { value: new THREE.Vector2(1, 1) },
    uColors: { value: [new THREE.Color(), new THREE.Color()] },
    uOpacity: { value: 1 }, uOutline: { value: new THREE.Vector2() },   // width px, opacity
    uSprite: { value: sprite }, uSpriteExtent: { value: 0 },            // the sprite's width, × the marker's; 0: plain circles
  };
  // Two passes: every station but the selected one, then that one over them
  const material = (top) => new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.CustomBlending,          // premultiplied
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { ...SHARED, ...look, uTop: { value: top } },
    vertexShader: /* glsl */ `
      attribute vec3 at;
      attribute vec2 from, to;
      uniform vec2 uViewport, uOn;
      uniform float uTop, uTerrain, uMix, uMaxSize, uMinSize, uSqrt, uScale, uSpriteExtent;
      varying vec2 vPx;            // from the circle's centre
      varying float vRadius, vSide, vDim;
      ${DIM_VERTEX}
      void main() {
        int station = gl_InstanceID / 2;
        vDim = dimOf(station);
        vec2 both = mix(from, to, uMix);
        bool arrivals = (both.y > both.x) == (gl_InstanceID % 2 == 0);
        float v = arrivals ? both.y : both.x;
        float size = v > 0.0 ? max((uSqrt > 0.5 ? sqrt(v) : v) * uMaxSize, uMinSize) : 0.0;
        vRadius = size * 0.5 * uScale * (arrivals ? uOn.y : uOn.x);
        vSide = arrivals ? 1.0 : 0.0;
        if ((abs(uSelect.y - float(station)) < 0.5 ? 1.0 : 0.0) != uTop) vRadius = 0.0;   // the other pass's
        float reach = vRadius <= 0.0 ? 0.0 : uSpriteExtent > 0.0 ? vRadius * uSpriteExtent : vRadius + 1.0;
        vPx = position.xy * reach;
        gl_Position = projectionMatrix * viewMatrix * vec4(at.x, at.y * uTerrain, at.z, 1.0);
        gl_Position.xy += vPx * 2.0 / uViewport * gl_Position.w;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uSprite;
      uniform float uSpriteExtent, uOpacity;
      uniform vec2 uOutline;
      uniform vec3 uColors[2];
      varying vec2 vPx;
      varying float vRadius, vSide, vDim;
      ${DIM_FRAGMENT}
      void main() {
        float small = min(1.0, vRadius * 2.0);     // under 1 px they fade instead
        if (uSpriteExtent > 0.0) {
          vec2 uv = vPx / (vRadius * uSpriteExtent) * 0.5 + 0.5;
          gl_FragColor = texture2D(uSprite, vec2((uv.x + step(0.5, vSide)) * 0.5, uv.y), -0.7) * (uOpacity * small);
          gl_FragColor.rgb = dimmed(gl_FragColor.rgb, vDim);
          return;
        }
        float d = length(vPx), px = max(fwidth(d), 1e-4);
        float inside = clamp((vRadius - d) / px + 0.5, 0.0, 1.0);
        float line = uOutline.x > 0.0 ? clamp((d - vRadius + uOutline.x) / px + 0.5, 0.0, 1.0) * uOutline.y : 0.0;
        float a = (line + uOpacity * (1.0 - line)) * inside * small;
        gl_FragColor = vec4(dimmed(vSide < 0.5 ? uColors[0] : uColors[1], vDim) * a, a);
      }`,
  });
  const group = new THREE.Group();
  const passes = [0, 1].map((top) => {
    const mesh = new THREE.Mesh(geometry, material(top));
    mesh.frustumCulled = false;
    mesh.renderOrder = 19 + top * 0.1;       // under the columns
    group.add(mesh);
    return mesh.material;
  });

  /** A circle's width now, px: of a station's departures (k 0) or arrivals (1) */
  function widthOf(i, k) {
    const c = CONFIG.stationCircles, v = to.array[i * 2 + k];
    if (!group.visible || v <= 0 || !look.uOn.value.getComponent(k)) return 0;
    return Math.max((look.uSqrt.value ? Math.sqrt(v) : v) * c.maxSize, c.minSize) * look.uScale.value;
  }

  return {
    group,
    /** The width of a station's larger circle, px */
    size: (i) => Math.max(widthOf(i, 0), widthOf(i, 1)),
    /** values: [departures, arrivals] per station. Call before the columns' setValues, which starts mix again */
    setValues(values) {
      for (let i = 0; i < n * 2; i++) {
        from.array[i] += (to.array[i] - from.array[i]) * mix.value;
        to.array[i] = values[i] / maxRiders;
      }
      from.needsUpdate = to.needsUpdate = true;
    },
    /** Each frame. shown: 0 shrunk away to 1 full size; distance: m, the zoom */
    update(shown, distance) {
      const c = CONFIG.stationCircles;
      const near = Math.log(CONFIG.tiltStartDistance), far = Math.log(CONFIG.maxZoomDistance);
      const out = far > near ? THREE.MathUtils.clamp((Math.log(distance) - near) / (far - near), 0, 1) : 0;
      look.uScale.value = shown * (1 + (c.overviewScale - 1) * out);
    },
    refresh() {
      const c = CONFIG.stationCircles;
      look.uMaxSize.value = c.maxSize;
      look.uMinSize.value = c.minSize;
      look.uSqrt.value = c.scale === 'sqrt' ? 1 : 0;
      look.uOpacity.value = c.opacity;
      look.uOutline.value.set(c.outlineWidth, c.outlineOpacity);
      CONFIG.stations.classes.forEach((cls, k) => look.uColors.value[k]?.set(cls.color));
      for (const m of passes) m.blendDst = c.blend === 'additive' ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor;
      look.uSpriteExtent.value = 0;
      if (!c.symbol?.layers?.length) return;
      const size = markerExtent(c.symbol, SPRITE_SIZE) * 2 + 2, k = SPRITE_PX / size;
      const ctx = canvas.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      CONFIG.stations.classes.forEach((cls, i) => {
        ctx.setTransform(k, 0, 0, k, SPRITE_PX * (i + 0.5), SPRITE_PX / 2);
        drawMarkers(ctx, c.symbol, { color: cls.color, size: SPRITE_SIZE, icons: ICONS });
      });
      sprite.needsUpdate = true;
      look.uSpriteExtent.value = size / SPRITE_SIZE;
    },
    /** Show or hide departures (0) or arrivals (1) */
    showSide(k, on) { look.uOn.value.setComponent(k, on ? 1 : 0); },
    /** The station whose circle is at a point (CSS px), the smallest if several, or -1 */
    pick(x, y, camera, width, height) {
      const p = new THREE.Vector3();
      let best = -1, smallest = Infinity;
      for (let i = 0; i < n * 2; i++) {
        const r = widthOf(i >> 1, i % 2) / 2;
        if (r <= 0 || r >= smallest) continue;
        const s = (i >> 1) * 3;
        p.set(at[s], at[s + 1] * SHARED.uTerrain.value, at[s + 2]).project(camera);
        const cx = (p.x * 0.5 + 0.5) * width, cy = (0.5 - p.y * 0.5) * height;
        if (p.z <= 1 && Math.hypot(cx - x, cy - y) <= r) { best = i >> 1; smallest = r; }
      }
      return best;
    },
  };
}
