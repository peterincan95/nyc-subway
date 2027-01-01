// The ground: water, land and shoreline, flat at y = 0. Drawn in order without depth, before
// everything that stands on it. Each layer is a group of its own, one draw call per stroke or
// fill, and only redrawn when the view changes (see staticPass.js).
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { SHARED, RIBBON_VERTEX, RIBBON_FRAGMENT, FILL_FRAGMENT, strokesOf, fillsOf, strokeUniforms, fillUniforms, syncMeshes } from './symbolDraw.js';

const FADE_VERTEX = /* glsl */ `
  uniform float uZoomDistance;
  uniform float uFog;
  uniform vec2 uEdgeFade;
  varying float vFade;
  // Fades the ground into the water colour with distance and towards the edge of the map
  void setFade(vec3 world) {
    float d = uFog * distance(cameraPosition, world) / uZoomDistance;
    vFade = exp(-d * d) * (1.0 - smoothstep(uEdgeFade.x, uEdgeFade.y, length(world.xz)));
  }`;

const group = (order) => Object.assign(new THREE.Group(), { userData: { order } });

export function createBasemap(landBuffer, coastBuffer) {
  const [nVerts, nIdx] = new Uint32Array(landBuffer, 0, 2);
  const land = group(1), coast = group(2), water = group(0);

  const landGeometry = new THREE.BufferGeometry();
  landGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(landBuffer, 8, nVerts * 2), 2));
  landGeometry.setIndex(new THREE.BufferAttribute(new Uint32Array(landBuffer, 8 + nVerts * 8, nIdx), 1));
  const R = 120000;
  const waterGeometry = new THREE.BufferGeometry();
  waterGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-R, -R, -R, R, R, R, R, -R]), 2));
  waterGeometry.setIndex([0, 1, 2, 0, 2, 3]);

  const coastGeometry = new THREE.InstancedBufferGeometry();
  // x: which end (0 / 1), y: which side
  coastGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, -1, 1, -1, 1, 1, 0, 1]), 2));
  coastGeometry.setIndex([0, 1, 2, 0, 2, 3]);
  const segs = new THREE.InstancedInterleavedBuffer(new Float32Array(coastBuffer), 5);
  coastGeometry.setAttribute('ends', new THREE.InterleavedBufferAttribute(segs, 4, 0));
  coastGeometry.setAttribute('start', new THREE.InterleavedBufferAttribute(segs, 1, 4));
  coastGeometry.instanceCount = segs.count;

  const base = { transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide };
  const fillMesh = (geometry) => (fill) => new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    ...base,
    uniforms: { ...SHARED, ...fillUniforms([fill]), uOffset: { value: new THREE.Vector2(fill.offsetX ?? 0, fill.offsetY ?? 0) } },
    vertexShader: /* glsl */ `
      uniform vec2 uViewport;
      uniform vec2 uOffset;
      varying vec2 vGround;
      ${FADE_VERTEX}
      void main() {
        vGround = vec2(position.x, -position.y);
        vec3 w = vec3(position.x, 0.0, position.y);
        setFade(w);
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        gl_Position.xy += uOffset * 2.0 / uViewport * gl_Position.w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uMpp;
      uniform vec2 uEdgeFade;
      varying vec2 vGround;
      varying float vFade;
      ${FILL_FRAGMENT}
      void main() {
        vec4 c = symbolFill(vGround / uMpp, vGround / (2.0 * uEdgeFade.y) + 0.5, 0.0);
        gl_FragColor = vec4(c.rgb, c.a * vFade);
      }`,
  }));
  const coastMesh = (stroke) => new THREE.Mesh(coastGeometry, new THREE.ShaderMaterial({
    ...base,
    uniforms: { ...SHARED, ...strokeUniforms(stroke) },
    vertexShader: /* glsl */ `
      attribute vec4 ends;
      attribute float start;
      ${RIBBON_VERTEX}
      ${FADE_VERTEX}
      void main() {
        vec3 w0 = vec3(ends.x, 0.0, ends.y), w1 = vec3(ends.z, 0.0, ends.w);
        vec4 p0 = projectionMatrix * viewMatrix * vec4(w0, 1.0), p1 = projectionMatrix * viewMatrix * vec4(w1, 1.0);
        setFade(mix(w0, w1, position.x));
        gl_Position = ribbon(mix(p0, p1, position.x), p0, p1, position.y, start + position.x * distance(w0, w1));
      }`,
    fragmentShader: /* glsl */ `
      varying float vFade;
      ${RIBBON_FRAGMENT}
      void main() { gl_FragColor = vec4(uColor, strokeAlpha() * vFade); }`,
  }));

  return {
    water, land, coast,
    segments: segs.count,
    triangles: nIdx / 3,
    refresh() {
      // Water is the background colour; a symbol is drawn over it
      syncMeshes(water, CONFIG.water.symbol ? fillsOf(CONFIG.water) : [], fillMesh(waterGeometry));
      syncMeshes(land, fillsOf(CONFIG.land), fillMesh(landGeometry));
      syncMeshes(coast, strokesOf(CONFIG.coast), coastMesh);
    },
  };
}
