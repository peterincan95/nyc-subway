// Shadows the buildings and station columns cast in the sun: two depth maps seen from the sun, a sharp one for what is
// near the camera and a wider one for the distance. Like the other still layers they are only
// drawn again when the view changes, and the averaged frames (staticPass.js) soften their edges.
//
// Each map covers a circle around the ground in view, moved in whole texels, so edges don't crawl
// while panning. Where buildings haven't risen (see buildings.js) there's nothing to cast a
// shadow: there the sun is dimmed by how little sky the point sees instead.
import * as THREE from 'three';
import { CONFIG } from './config.js';

const REACH = [1.5, 4];            // how far each map reaches from the camera, x zoom distance
const ABOVE = 3000;                // m towards the sun in which buildings are still caught (columns can need more)

const emptyMap = () => {
  const t = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
  t.compareFunction = THREE.LessEqualCompare;
  return new THREE.WebGLRenderTarget(1, 1, { depthTexture: t });
};
const targets = [emptyMap(), emptyMap()];
export const SHADOW = {
  uShadowNear: { value: targets[0].depthTexture },
  uShadowFar: { value: targets[1].depthTexture },
  uShadowMatrix: { value: [new THREE.Matrix4(), new THREE.Matrix4()] },
  uShadowTexel: { value: new THREE.Vector2(1, 1) },    // m
  uShadowSize: { value: 1 },                           // texels
  uShadowOn: { value: new THREE.Vector2(0, 0) },       // strength of each map, 0 = not drawn
  uShadowSoft: { value: 1 },                           // m
  uShadowTall: { value: 0 },                           // 0–1, strength of the columns' shadows, also where no building has risen
  uShadowTurn: { value: 0 },                           // turns the samples, another way in each averaged frame
};

export const SHADOW_GLSL = /* glsl */ `
  uniform highp sampler2DShadow uShadowNear, uShadowFar;
  uniform mat4 uShadowMatrix[2];
  uniform vec2 uShadowTexel, uShadowOn;
  uniform float uShadowSize, uShadowSoft, uShadowTurn, uShadowTall;
  float shadowMap(highp sampler2DShadow map, mat4 m, float texel, vec3 world, vec3 n, out float inside) {
    vec3 p = (m * vec4(world + n * texel * 1.5, 1.0)).xyz;
    vec2 edge = smoothstep(0.5, 0.46, abs(p.xy - 0.5));
    inside = edge.x * edge.y;
    if (inside <= 0.0) return 1.0;
    float r = max(uShadowSoft / texel, 0.7) / uShadowSize, sum = 0.0;
    for (int i = 0; i < 4; i++) {
      float a = (float(i) + uShadowTurn) * 2.39996323;
      sum += texture(map, vec3(p.xy + vec2(cos(a), sin(a)) * r * sqrt(fract((float(i) + 0.5) * 0.25 + uShadowTurn * 0.61803399)), p.z));
    }
    return sum * 0.25;
  }
  // The part of the sun's light that gets here. open: the same guessed from the sky seen; risen: 0-1,
  // how far the buildings around have risen
  float sunReach(vec3 world, vec3 n, float open, float risen) {
    if (uShadowOn.x + uShadowOn.y <= 0.0 || risen + uShadowTall <= 0.0) return open;
    float in0 = 0.0, in1 = 0.0, s = open;
    if (uShadowOn.y > 0.0) { float far = shadowMap(uShadowFar, uShadowMatrix[1], uShadowTexel.y, world, n, in1); s = mix(s, far, in1); }
    if (uShadowOn.x > 0.0) { float near = shadowMap(uShadowNear, uShadowMatrix[0], uShadowTexel.x, world, n, in0); s = mix(s, near, in0); }
    s = mix(1.0, s, max(uShadowOn.x, uShadowOn.y));
    float inside = max(in0, in1);
    return mix(open * mix(1.0, s, uShadowTall * inside), s, risen * inside);
  }`;

export function createShadows(renderer) {
  const scene = new THREE.Scene();
  const suns = REACH.map(() => new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
  const frustums = REACH.map(() => new THREE.Frustum());
  const ray = new THREE.Vector3(), centre = new THREE.Vector3(), m = new THREE.Matrix4();
  const toMap = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  const used = [false, false];
  const swept = new THREE.Box3(), corner = new THREE.Vector3();
  suns.forEach((sun, i) => sun.layers.set(i + 1));   // a mesh says by its layers which maps it goes in
  let made = 0, above = ABOVE;

  /** Point a map at the ground in view up to some distance. Returns whether that is all of it */
  function aim(i, camera, reach, sunDir, size) {
    const points = [];
    let all = true;
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      ray.set(x, y, 0.5).unproject(camera).sub(camera.position).normalize();
      const d = ray.y < -1e-3 ? camera.position.y / -ray.y : Infinity;
      if (d > reach) all = false;
      points.push(new THREE.Vector3(camera.position.x + ray.x * Math.min(d, reach), 0, camera.position.z + ray.z * Math.min(d, reach)));
    }
    centre.set(0, 0, 0);
    for (const p of points) centre.addScaledVector(p, 0.25);
    // In steps, so the texels keep their size while the camera pans or turns
    const radius = 2 ** (Math.ceil(Math.log2(Math.max(...points.map((p) => p.distanceTo(centre)))) * 8) / 8);
    const sun = suns[i], texel = (2 * radius) / size, far = radius + above;
    sun.up.set(0, Math.abs(sunDir.y) > 0.99 ? 0 : 1, Math.abs(sunDir.y) > 0.99 ? -1 : 0);
    sun.position.copy(sunDir);
    sun.lookAt(0, 0, 0);
    sun.updateMatrixWorld();
    const right = new THREE.Vector3().setFromMatrixColumn(sun.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(sun.matrixWorld, 1);
    for (const axis of [right, up]) { const at = centre.dot(axis); centre.addScaledVector(axis, Math.round(at / texel) * texel - at); }
    sun.position.copy(centre).addScaledVector(sunDir, far);
    Object.assign(sun, { left: -radius, right: radius, top: radius, bottom: -radius, near: 0, far: 2 * far });
    sun.updateProjectionMatrix();
    sun.updateMatrixWorld();
    m.multiplyMatrices(sun.projectionMatrix, sun.matrixWorldInverse);
    frustums[i].setFromProjectionMatrix(m);
    SHADOW.uShadowMatrix.value[i].multiplyMatrices(toMap, m);
    SHADOW.uShadowTexel.value.setComponent(i, texel);
    return all;
  }

  return {
    scene,                         // what casts shadows
    /** Which maps (bit 0 near, bit 1 far) need what is in this box: only if its shadow can fall in view */
    catches(box, view, sunDir) {
      if (!used[0]) return 0;
      const fall = box.max.y / sunDir.y;
      swept.copy(box);
      swept.min.y = Math.min(swept.min.y, 0);
      swept.expandByPoint(corner.copy(box.min).addScaledVector(sunDir, -fall)).expandByPoint(corner.copy(box.max).addScaledVector(sunDir, -fall));
      if (!view.intersectsBox(swept)) return 0;
      const near = frustums[0].intersectsBox(box) ? 1 : 0;
      if (!used[1] || !frustums[1].intersectsBox(box)) return near;
      // A shadow lands where its caster is on the map, so one well inside the near map is never read from the far one
      let inside = true;
      for (let i = 0; i < 8 && inside; i++) {
        corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : Math.min(box.min.y, 0), i & 4 ? box.max.z : box.min.z).applyMatrix4(SHADOW.uShadowMatrix.value[0]);
        inside = Math.max(Math.abs(corner.x - 0.5), Math.abs(corner.y - 0.5)) < 0.44;
      }
      return near | (inside ? 0 : 2);
    },
    /** tallest: m, the highest thing that casts a shadow */
    update(camera, distance, sunDir, tallest = 0) {
      above = Math.max(ABOVE, Math.min(tallest / Math.max(sunDir.y, 0.05), 60000));
      const { shadows, shadowStrength, shadowSoftness, shadowSize } = CONFIG.light;
      used[0] = used[1] = shadows && shadowStrength > 0 && sunDir.y > 0.02;
      const size = used[0] ? Math.min(shadowSize, renderer.capabilities.maxTextureSize) : 1;
      if (size !== made) {
        // Cleared once, so a map that isn't drawn yet can still be read
        for (const t of targets) { t.setSize(size, size); renderer.setRenderTarget(t); renderer.clear(); }
        renderer.setRenderTarget(null);
        made = size;
      }
      if (used[0]) used[1] = !aim(0, camera, distance * REACH[0], sunDir, size);
      if (used[1]) aim(1, camera, distance * REACH[1], sunDir, size);
      SHADOW.uShadowSize.value = size;
      SHADOW.uShadowSoft.value = shadowSoftness;
      SHADOW.uShadowOn.value.set(used[0] ? shadowStrength : 0, used[1] ? shadowStrength : 0);
    },
    render() {
      suns.forEach((sun, i) => {
        if (!used[i]) return;
        renderer.setRenderTarget(targets[i]);
        renderer.clear();
        renderer.render(scene, sun);
      });
      renderer.setRenderTarget(null);
    },
  };
}
