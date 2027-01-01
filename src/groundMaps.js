// The ground's shading maps (scripts/prep_ground.py): terrain slope, sky seen between buildings,
// and the buildings' cover and height, which stand in for them where they're too small to draw.
// And where it is green (scripts/prep_greenspace.py).
// One channel each. Until one has loaded, a single neutral pixel takes its place.
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { DATA_URL } from './data.js';
import { SHARED } from './symbolDraw.js';

const pixel = (v) => {
  const t = new THREE.DataTexture(new Uint8Array([v]), 1, 1, THREE.RedFormat);
  t.needsUpdate = true;
  return t;
};
const MAPS = {
  uSlopeX: ['ground_slope_x', 128], uSlopeZ: ['ground_slope_z', 128], uSky: ['ground_sky', 255],
  uCover: ['ground_cover', 0], uTall: ['ground_height', 0],
  uFarSlopeX: ['region_slope_x', 128], uFarSlopeZ: ['region_slope_z', 128],
  uGreen: ['ground_green.png', 0], uFarGreen: ['region_green.png', 0],
};

export const GROUND = {
  ...Object.fromEntries(Object.entries(MAPS).map(([k, [, v]]) => [k, { value: pixel(v) }])),
  uCityBox: { value: new THREE.Vector3(0, 0, 1) },       // west, north, side (m)
  uRegionBox: { value: new THREE.Vector3(0, 0, 1) },
  uMaxSlope: { value: 1 },
  uMaxTall: { value: 1 },
  uGreenReach: { value: 4 },                             // px from a park's edge the green maps go (REACH in prep_greenspace.py)
  uTerrain: SHARED.uTerrain,                             // vertical exaggeration
  uTallScale: { value: 1 },                              // of the buildings
  uRise: { value: new THREE.Vector2(1, 2) },             // px tall at which a building starts to rise, and stands full height
  uEye: { value: new THREE.Vector3() },                  // the camera (the shadow maps are drawn from the sun)
  uMppPer: { value: 1 },                                 // m per CSS px, per m of distance from the camera
};

export async function loadGroundMaps(onLoad) {
  const info = await fetch(`${DATA_URL}ground.json`).then((r) => r.json());
  GROUND.uCityBox.value.fromArray(info.box);
  GROUND.uRegionBox.value.fromArray(info.region);
  GROUND.uMaxSlope.value = info.maxSlope;
  GROUND.uMaxTall.value = info.maxHeight;
  const loader = new THREE.ImageBitmapLoader();
  // Row 0 of an image is north, which is where v = 0 is needed: no flip. The values aren't colours
  loader.setOptions({ imageOrientation: 'none', colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  await Promise.all(Object.entries(MAPS).map(async ([uniform, [file]]) => {
    const image = await loader.loadAsync(`${DATA_URL}${file.includes('.') ? file : `${file}.jpg`}`);
    const t = new THREE.Texture(image);
    t.format = THREE.RedFormat;
    t.flipY = false;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.anisotropy = 4;
    t.unpackAlignment = 1;
    t.needsUpdate = true;
    t.onUpdate = () => image.close();                    // on the GPU now: free the decoded copy
    GROUND[uniform].value.dispose();
    GROUND[uniform].value = t;
    onLoad();
  }));
}

/** rise(): how far a building of some height has risen, at some distance from the camera */
export const RISE_GLSL = /* glsl */ `
  uniform vec2 uRise;
  uniform float uMppPer, uTallScale;
  uniform vec3 uEye;
  float rise(float height, vec3 world) {
    float px = height * uTallScale / (uMppPer * distance(uEye, world));
    return smoothstep(uRise.x, uRise.y, px);
  }`;
