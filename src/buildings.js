// A million buildings as extruded footprints, in tiles of three levels of detail (see
// scripts/prep_buildings.py). A tile is swapped for its four finer ones once the detail it leaves
// out would show on screen; finer tiles load as they're needed.
//
// Seen from far away, buildings would be specks smaller than a pixel, which flicker. So a building
// only rises from the ground once it is a few px tall, towers long before houses. Until then the
// ground's maps show it (terrain.js): same colour, same light, averaged to the pixel. As it rises
// its walls also turn from the roof's brightness to their own. Tiles hold their buildings tallest
// first, so those not up yet aren't drawn at all.
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { DATA_URL } from './data.js';
import { SHARED, FILL_FRAGMENT, EVERYWHERE, fillsOf, fillUniforms } from './symbolDraw.js';
import { LIGHT, LIGHT_GLSL, FADE_GLSL } from './lighting.js';
import { GROUND, RISE_GLSL } from './groundMaps.js';

const LEFT_OUT = [0, 3, 9];       // m of detail each level leaves out
const WORKERS = 2;

const VERTEX = /* glsl */ `
  attribute vec4 a;               // x, z, height, ground of a vertex
  #ifdef WALLS
    attribute vec4 b;             // and of the next one along the wall
  #endif
  uniform float uTerrain;
  uniform vec3 uCityBox;
  uniform sampler2D uSky;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying float vSky;
  varying float vRisen;
  ${RISE_GLSL}
  void main() {
    vec3 p = (modelMatrix * vec4(a.x, 0.0, a.y, 1.0)).xyz;
    float height = a.z * 0.1, ground = a.w * 0.1 * uTerrain;
    p.y = ground;
    float up = rise(height, p);
    vRisen = up;
    #ifdef WALLS
      if (height <= 0.0 || up <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
      vec3 q = (modelMatrix * vec4(b.x, 0.0, b.y, 1.0)).xyz;
      vec2 along = q.xz - p.xz;
      vNormal = normalize(mix(vec3(0.0, 1.0, 0.0), vec3(along.y, 0.0, -along.x) / max(length(along), 1e-3), up));
      p.xz = mix(p.xz, q.xz, position.x);
      float top = height * uTallScale * up;
      // Down into the ground, for slopes, but not below the water
      float foot = max(ground - 12.0 * uTerrain, min(ground, 0.0));
      float street = textureLod(uSky, (p.xz - uCityBox.xy) / uCityBox.z, 0.0).r;
      vSky = mix(street, mix(street, 1.0, clamp(top / 60.0, 0.3, 1.0)), position.y);
      p.y = mix(foot, ground + top, position.y);
    #else
      // Not risen: under the ground. Not off the screen: where only part of a roof has risen, that
      // would stretch it across the map, and its shadow with it
      if (up <= 0.0) p.y -= 30.0;
      vNormal = vec3(0.0, 1.0, 0.0);
      vSky = 1.0;
      p.y += height * uTallScale * up;
    #endif
    vWorld = p;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
    #ifndef WALLS
      // And behind everything: water sits a little further back than it is (basemap.js), so 30 m isn't enough to hide there
      if (up <= 0.0) gl_Position.z = gl_Position.w * 0.99999;
    #endif
  }`;
const FRAGMENT = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying float vSky;
  varying float vRisen;
  uniform float uMpp;
  ${LIGHT_GLSL}
  ${FADE_GLSL}
  #ifdef SYMBOL
    ${FILL_FRAGMENT}
  #else
    uniform vec4 uFillColor[4];
  #endif
  void main() {
    #ifdef SYMBOL
      vec3 base = symbolFill(vec2(vWorld.x, -vWorld.z) / uMpp, vec2(0.5), 0.0).rgb;
    #else
      vec3 base = uFillColor[0].rgb;
    #endif
    gl_FragColor = vec4(mix(uHaze, lit(base, vNormal, vSky, sunReach(vWorld, vNormal, openness(vSky), vRisen)), fadeAt(vWorld)), 1.0);
  }`;

export function createBuildings(onLoad, shadows) {
  const group = new THREE.Group();
  const make = (defines) => new THREE.ShaderMaterial({
    defines,
    transparent: true,            // only to be drawn in order, after the ground
    blending: THREE.NoBlending,
    uniforms: { ...SHARED, ...LIGHT, ...GROUND, ...fillUniforms(fillsOf(CONFIG.buildings)) },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
  });
  const walls = make({ WALLS: 1 }), roofs = make({});
  const cast = (defines) => new THREE.ShaderMaterial({
    defines, uniforms: { ...SHARED, ...GROUND }, vertexShader: VERTEX, fragmentShader: 'void main() {}', colorWrite: false,
    side: defines.WALLS ? THREE.FrontSide : THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
  });
  const wallCast = cast({ WALLS: 1 }), roofCast = cast({});
  const quad = { position: new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2), index: new THREE.BufferAttribute(new Uint16Array([0, 2, 1, 0, 3, 2]), 1) };

  const tiles = new Map();        // "level/x_z" -> tile
  let roots = [], tick = 0, unit = [1, 1, 1], size = [1, 1, 1];
  const stats = { casting: 0, shown: 0, tiles: 0, loaded: 0 };

  // ---------- Loading ----------
  const workers = Array.from({ length: WORKERS }, () => Object.assign(
    new Worker(new URL('./buildingWorker.js', import.meta.url), { type: 'module' }), { onmessage: ({ data }) => receive(data) }));
  let wanted = [], loading = 0;
  function pump() {
    while (loading < WORKERS * 2 && wanted.length) {
      const t = wanted.shift();
      if (t.state !== 'none') continue;
      t.state = 'loading';
      workers[loading++ % WORKERS].postMessage({ id: t.id, url: new URL(`${DATA_URL}buildings/${t.id}.bin`, document.baseURI).href });
    }
  }
  function receive({ id, error, points, roofs: index, heights, wallEnd, roofEnd }) {
    const t = tiles.get(id);
    loading--;
    if (error) { console.error(error); t.state = 'failed'; pump(); return; }
    const wall = new THREE.InstancedBufferGeometry();
    wall.setAttribute('position', quad.position);
    wall.setIndex(quad.index);
    const each = new THREE.InstancedInterleavedBuffer(points, 4);
    wall.setAttribute('a', new THREE.InterleavedBufferAttribute(each, 4, 0));
    wall.setAttribute('b', new THREE.InterleavedBufferAttribute(each, 4, 4));
    const roof = new THREE.BufferGeometry();
    roof.setAttribute('a', new THREE.BufferAttribute(points, 4));
    roof.setIndex(new THREE.BufferAttribute(index, 1));
    t.meshes = [new THREE.Mesh(wall, walls), new THREE.Mesh(roof, roofs)];
    t.casts = [new THREE.Mesh(wall, wallCast), new THREE.Mesh(roof, roofCast)];
    for (const m of [...t.meshes, ...t.casts]) {
      m.geometry.boundingSphere = EVERYWHERE;
      m.frustumCulled = false;
      m.renderOrder = 3;
      m.matrixAutoUpdate = false;
      m.matrix.makeScale(unit[t.level], 1, unit[t.level]).setPosition((t.x + 0.5) * size[t.level], 0, (t.z + 0.5) * size[t.level]);
      m.visible = false;
      (t.casts.includes(m) ? shadows.scene : group).add(m);
    }
    Object.assign(t, { state: 'ready', heights, wallEnd, roofEnd });
    stats.loaded++;
    pump();
    onLoad();
  }
  function drop(t) {
    shadows.scene.remove(...t.casts);
    for (const m of t.meshes) {
      group.remove(m);
      m.geometry.deleteAttribute('position');       // shared between tiles
      if (m.geometry.index === quad.index) m.geometry.setIndex(null);
      m.geometry.dispose();
    }
    Object.assign(t, { state: 'none', meshes: null, casts: null, heights: null, wallEnd: null, roofEnd: null });
    stats.loaded--;
  }

  fetch(`${DATA_URL}buildings/index.json`).then((r) => r.json()).then((info) => {
    unit = info.unit;
    size = info.tile;
    for (const [level, x, z, , , top, x0, z0, x1, z1] of info.tiles) {
      const id = `${level}/${x}_${z}`;
      tiles.set(id, { id, level, x, z, top, box: new THREE.Box3(new THREE.Vector3(x0, 0, z0), new THREE.Vector3(x1, top, z1)), state: 'none', children: [], used: 0 });
    }
    for (const t of tiles.values()) {
      const parent = tiles.get(`${t.level + 1}/${Math.floor(t.x / 2)}_${Math.floor(t.z / 2)}`);
      if (parent) parent.children.push(t);
      else roots.push(t);
    }
    wanted = [...roots];
    pump();
  }).catch(console.error);

  // ---------- Choosing what to draw ----------
  const frustum = new THREE.Frustum(), m = new THREE.Matrix4(), box = new THREE.Box3();
  function show(t, near, seen, casts) {
    // The first ones, tall enough to have begun to rise here
    const least = (GROUND.uRise.value.x * near * GROUND.uMppPer.value * 10) / Math.max(CONFIG.buildings.heightScale, 0.01);
    let lo = 0, hi = t.heights.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (t.heights[mid] > least) lo = mid + 1; else hi = mid; }
    t.used = tick;
    if (!lo) return;
    const [wall, roof] = t.meshes;
    wall.visible = roof.visible = seen;
    for (const c of t.casts) { c.visible = casts > 0; c.layers.mask = casts << 1; }
    wall.geometry.instanceCount = t.wallEnd[lo - 1] - 1;       // the last point only ends a wall
    roof.geometry.setDrawRange(0, t.roofEnd[lo - 1]);
    if (casts) stats.casting++;
    if (!seen) return;
    stats.shown += lo;
    stats.tiles++;
  }
  function visit(t, camera) {
    box.copy(t.box);
    box.max.y = t.top * Math.max(CONFIG.buildings.heightScale, CONFIG.land.exaggeration, 1);
    const seen = frustum.intersectsBox(box), casts = shadows.catches(box, frustum, LIGHT.uSunDir.value);
    if (!seen && !casts) return;
    const near = Math.max(box.distanceToPoint(camera.position), camera.near);
    const finer = t.children.length && LEFT_OUT[t.level] * CONFIG.buildings.detail > near * GROUND.uMppPer.value;
    if (finer) {
      for (const c of t.children) { c.used = tick; if (c.state === 'none') wanted.push(Object.assign(c, { near: c.box.distanceToPoint(camera.position) })); }
      if (t.state !== 'ready' || t.children.every((c) => c.state === 'ready' || c.state === 'failed')) {
        for (const c of t.children) visit(c, camera);
        return;
      }
    }
    if (t.state === 'ready') show(t, near, seen, casts);
    else if (t.state === 'none') wanted.push(Object.assign(t, { near }));
  }

  return {
    group,
    stats,
    /** Before each redraw of the map: choose tiles for the camera, and ask for missing ones */
    update(camera) {
      if (!roots.length) return;
      tick++;
      stats.shown = stats.tiles = stats.casting = 0;
      wanted = [];
      for (const t of tiles.values()) if (t.meshes) for (const mesh of [...t.meshes, ...t.casts]) mesh.visible = false;
      frustum.setFromProjectionMatrix(m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      for (const t of roots) visit(t, camera);
      for (const t of roots) if (t.state === 'none' && !wanted.includes(t)) wanted.push(Object.assign(t, { near: 1e9 }));
      wanted.sort((a, b) => a.near - b.near);
      pump();
      // Keep the most recently used tiles; the coarsest always stay
      if (stats.loaded > CONFIG.buildings.keepTiles) {
        const old = [...tiles.values()].filter((t) => t.state === 'ready' && t.used < tick && !roots.includes(t)).sort((a, b) => a.used - b.used);
        old.slice(0, stats.loaded - CONFIG.buildings.keepTiles).forEach(drop);
      }
    },
    refresh() {
      const c = CONFIG.buildings;
      GROUND.uTallScale.value = c.heightScale;
      GROUND.uRise.value.set(c.riseStart, Math.max(c.riseEnd, c.riseStart + 0.01));
      for (const material of [walls, roofs]) {
        const symbol = !!c.symbol?.layers?.length;
        if (symbol !== 'SYMBOL' in material.defines) {
          if (symbol) material.defines.SYMBOL = 1; else delete material.defines.SYMBOL;
          material.needsUpdate = true;
        }
        for (const [k, u] of Object.entries(fillUniforms(fillsOf(c)))) material.uniforms[k].value = u.value;
      }
    },
  };
}
