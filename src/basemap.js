// The ground: water at height 0, the land's terrain and the shoreline, lit by the sun and sky.
// Each layer is a group of its own, one draw call per stroke or fill, and only redrawn when the
// view changes (see staticPass.js).
//
// The land's mesh only has the terrain's shape; its shading comes from maps (groundMaps.js), which
// also show the buildings too small to be drawn (buildings.js).
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { SHARED, RIBBON_VERTEX, RIBBON_FRAGMENT, FILL_FRAGMENT, strokesOf, fillsOf, strokeUniforms, fillUniforms, syncMeshes } from './symbolDraw.js';
import { LIGHT, LIGHT_GLSL, FADE_GLSL } from './lighting.js';
import { GROUND, RISE_GLSL } from './groundMaps.js';

const group = (order) => Object.assign(new THREE.Group(), { userData: { order } });

export function createBasemap(landBuffer, coastBuffer) {
  const [nVerts, nIdx] = new Uint32Array(landBuffer, 0, 2);
  const land = group(1), coast = group(2), water = group(0);

  const landGeometry = new THREE.BufferGeometry();
  landGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(landBuffer, 8, nVerts * 3), 3));
  landGeometry.setIndex(new THREE.BufferAttribute(new Uint32Array(landBuffer, 8 + nVerts * 12, nIdx), 1));
  const R = 120000;
  const waterGeometry = new THREE.BufferGeometry();
  waterGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-R, -R, 0, -R, R, 0, R, R, 0, R, -R, 0]), 3));
  waterGeometry.setIndex([0, 1, 2, 0, 2, 3]);

  const coastGeometry = new THREE.InstancedBufferGeometry();
  // x: which end (0 / 1), y: which side
  coastGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, -1, 1, -1, 1, 1, 0, 1]), 2));
  coastGeometry.setIndex([0, 1, 2, 0, 2, 3]);
  const segs = new THREE.InstancedInterleavedBuffer(new Float32Array(coastBuffer), 5);
  coastGeometry.setAttribute('ends', new THREE.InterleavedBufferAttribute(segs, 4, 0));
  coastGeometry.setAttribute('start', new THREE.InterleavedBufferAttribute(segs, 1, 4));
  coastGeometry.instanceCount = segs.count;

  const surface = (geometry, uniforms, shade, behind = 0) => (fill) => new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    uniforms: { ...SHARED, ...LIGHT, ...GROUND, ...uniforms, ...fillUniforms([fill]), uOffset: { value: new THREE.Vector2(fill.offsetX ?? 0, fill.offsetY ?? 0) } },
    vertexShader: /* glsl */ `
      uniform vec2 uViewport;
      uniform vec2 uOffset;
      uniform float uTerrain;
      varying vec3 vWorld;
      void main() {
        vWorld = vec3(position.x, position.z * uTerrain, position.y);
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
        gl_Position.xy += uOffset * 2.0 / uViewport * gl_Position.w;
        gl_Position.z += ${behind.toFixed(4)} * (gl_Position.w - gl_Position.z);   // that part further away, for the depth test only
      }`,
    fragmentShader: /* glsl */ `
      uniform float uMpp;
      varying vec3 vWorld;
      ${LIGHT_GLSL}
      ${FADE_GLSL}
      ${FILL_FRAGMENT}
      ${shade}
      void main() {
        vec2 ground = vec2(vWorld.x, -vWorld.z);
        vec4 c = symbolFill(ground / uMpp, ground / (2.0 * uEdgeFade.y) + 0.5, 0.0);
        gl_FragColor = vec4(shade(c.rgb), c.a * fadeAt(vWorld));
      }`,
  }));
  const landLook = { uBuilding: { value: new THREE.Color() }, uBuildings: { value: 1 }, uRelief: { value: 1 } };
  const landMesh = surface(landGeometry, landLook, /* glsl */ `
    uniform sampler2D uSlopeX, uSlopeZ, uSky, uCover, uTall, uFarSlopeX, uFarSlopeZ;
    uniform vec3 uCityBox, uRegionBox, uBuilding;
    uniform float uMaxSlope, uMaxTall, uTerrain, uBuildings, uRelief;
    ${RISE_GLSL}
    vec2 slope(vec2 s) { s = s * 2.0 - 256.0 / 255.0;   // 128 is flat
      return sign(s) * s * s * uMaxSlope; }
    float mass(vec2 uv) { float t = texture2D(uTall, uv).r; return t * t * uMaxTall * texture2D(uCover, uv).r; }
    vec3 shade(vec3 color) {
      vec2 uv = (vWorld.xz - uCityBox.xy) / uCityBox.z, far = (vWorld.xz - uRegionBox.xy) / uRegionBox.z;
      vec2 e = smoothstep(0.0, 0.02, min(uv, 1.0 - uv));
      float city = e.x * e.y;
      vec2 s = mix(slope(vec2(texture2D(uFarSlopeX, far).r, texture2D(uFarSlopeZ, far).r)), slope(vec2(texture2D(uSlopeX, uv).r, texture2D(uSlopeZ, uv).r)), city) * uTerrain;
      float sky = mix(1.0, texture2D(uSky, uv).r, city * uBuildings);
      // Buildings not drawn here, or not fully risen yet
      float tall = texture2D(uTall, uv).r;
      tall *= tall * uMaxTall;
      float risen = rise(tall, vWorld);
      float flat_ = city * uBuildings * (1.0 - risen);
      float cover = texture2D(uCover, uv).r * flat_;
      if (flat_ > 0.0 && uRelief > 0.0) {
        // Their mass as a soft relief, for the sun: slopes over a pixel or a texel, the larger
        float step_ = max(max(length(dFdx(uv)), length(dFdy(uv))), 1.0 / 4096.0);
        vec2 dx = vec2(step_, 0.0);
        s += vec2(mass(uv + dx.xy) - mass(uv - dx.xy), mass(uv + dx.yx) - mass(uv - dx.yx)) / (2.0 * step_ * uCityBox.z) * uRelief * flat_;
      }
      vec3 n = normalize(vec3(-s.x, 1.0, -s.y));
      // Open ground has no buildings of its own, but their shadows still reach it
      if (texture2D(uCover, uv).r < 0.02) risen = rise(12.0, vWorld);
      float sun = sunReach(vWorld, vec3(0.0, 1.0, 0.0), openness(sky), city * uBuildings * risen);
      return mix(lit(color, n, sky, sun), lit(uBuilding, n, 1.0, 1.0), cover);
    }`);
  const waterLook = { uRoughness: { value: 0.3 }, uGlint: { value: 1 }, uSheen: { value: 0.4 } };
  const waterMesh = surface(waterGeometry, waterLook, /* glsl */ `
    uniform float uRoughness, uGlint, uSheen;
    vec3 shade(vec3 color) {
      vec3 n = vec3(0.0, 1.0, 0.0), v = normalize(cameraPosition - vWorld), h = normalize(v + uSunDir);
      float nv = max(v.y, 1e-3), nl = max(uSunDir.y, 0.0), nh = h.y;
      // The sun's glint (GGX, as in three.js' standard material), and the sky reflected more the
      // flatter you look across (Schlick; water reflects 2% straight down)
      float a = uRoughness * uRoughness, a2 = a * a, q = nh * nh * (a2 - 1.0) + 1.0;
      float d = a2 / (3.14159 * q * q);
      float vis = 0.5 / max(nl * sqrt(nv * nv * (1.0 - a2) + a2) + nv * sqrt(nl * nl * (1.0 - a2) + a2), 1e-4);
      float f = 0.02 + 0.98 * pow(1.0 - max(dot(v, h), 0.0), 5.0), fresnel = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
      float sun = sunReach(vWorld, n, 1.0, 1.0);
      return lit(color, n, 1.0, sun) + uSunLight * (d * vis * f * nl * uGlint * sun) + uSkyLight * (fresnel * uSheen);
    }`, 0.003);           // behind the land: much of the shore is at the water's own height, and the two would flicker
  const coastMesh = (stroke) => new THREE.Mesh(coastGeometry, new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { ...SHARED, ...strokeUniforms(stroke) },
    vertexShader: /* glsl */ `
      attribute vec4 ends;
      attribute float start;
      varying vec3 vWorld;
      ${RIBBON_VERTEX}
      void main() {
        vec3 w0 = vec3(ends.x, 0.0, ends.y), w1 = vec3(ends.z, 0.0, ends.w);
        vec4 p0 = projectionMatrix * viewMatrix * vec4(w0, 1.0), p1 = projectionMatrix * viewMatrix * vec4(w1, 1.0);
        vWorld = mix(w0, w1, position.x);
        gl_Position = ribbon(mix(p0, p1, position.x), p0, p1, position.y, start + position.x * distance(w0, w1));
        gl_Position.z -= 0.004 * gl_Position.w * (1.0 - gl_Position.z / gl_Position.w);   // clear of the ground it runs along
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld;
      ${FADE_GLSL}
      ${RIBBON_FRAGMENT}
      void main() { gl_FragColor = vec4(uColor, strokeAlpha() * fadeAt(vWorld)); }`,
  }));

  return {
    water, land, coast,
    /** 1 to show buildings in the ground's shading, 0 to hide them with the buildings layer */
    showBuildings(on) { landLook.uBuildings.value = on ? 1 : 0; },
    segments: segs.count,
    triangles: nIdx / 3,
    refresh() {
      const w = CONFIG.water;
      waterLook.uRoughness.value = Math.max(w.roughness, 0.02);
      waterLook.uGlint.value = w.glint;
      waterLook.uSheen.value = w.sheen;
      landLook.uBuilding.value.set(CONFIG.buildings.color);
      landLook.uRelief.value = CONFIG.buildings.farRelief;
      SHARED.uTerrain.value = CONFIG.land.exaggeration;
      syncMeshes(water, fillsOf(w), waterMesh);
      syncMeshes(land, fillsOf(CONFIG.land), landMesh);
      syncMeshes(coast, strokesOf(CONFIG.coast).filter((s) => s.width > 0), coastMesh);
    },
  };
}
