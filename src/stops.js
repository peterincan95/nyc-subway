// A small marker on the ground at every station, so there's something to point at in the
// connections view
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { EVERYWHERE, SHARED } from './symbolDraw.js';
import { drawMarkers, markerExtent } from './symbol.js';
import { ICONS } from './icons.js';

const SPRITE_PX = 128;

/** A marker's size in px at a zoom distance: from startSize to endSize, evenly with each step of zoom */
function sizeAt(distance) {
  const { startSize, endSize } = CONFIG.stops;
  const far = Math.log(CONFIG.maxZoomDistance), near = Math.log(CONFIG.minZoomDistance);
  const t = far > near ? THREE.MathUtils.clamp((far - Math.log(distance)) / (far - near), 0, 1) : 0;
  return startSize + (endSize - startSize) * t;
}

export function createStops(stations) {
  const canvas = Object.assign(document.createElement('canvas'), { width: SPRITE_PX, height: SPRITE_PX });
  const sprite = new THREE.CanvasTexture(canvas);
  sprite.premultiplyAlpha = true;
  sprite.generateMipmaps = true;             // drawn at any size
  sprite.minFilter = THREE.LinearMipmapLinearFilter;
  sprite.colorSpace = THREE.SRGBColorSpace;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(stations.flatMap((s) => [s.x, s.y ?? 0, s.z])), 3));
  geometry.boundingSphere = EVERYWHERE;
  const uniforms = { uTerrain: SHARED.uTerrain, uSprite: { value: sprite }, uSize: { value: 1 }, uOpacity: { value: 1 }, uFade: { value: 1 } };
  const points = new THREE.Points(geometry, new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms,
    vertexShader: `
      uniform float uSize, uTerrain;
      void main() { gl_Position = projectionMatrix * viewMatrix * vec4(position * vec3(1.0, uTerrain, 1.0), 1.0); gl_PointSize = uSize; }`,
    fragmentShader: `
      uniform sampler2D uSprite;
      uniform float uOpacity, uFade;
      void main() { gl_FragColor = texture2D(uSprite, gl_PointCoord) * (uOpacity * uFade); }`,
  }));
  points.frustumCulled = false;
  points.renderOrder = 5;

  let drawn = 1, pointSize = 1;              // px: the size the sprite was drawn for, and the whole sprite's then

  return {
    points,
    fade: uniforms.uFade,
    size: 1,                                 // px, at the zoom now
    /** Size the markers for the zoom; called before each frame */
    setZoom(distance) {
      this.size = sizeAt(distance);
      uniforms.uSize.value = pointSize * this.size / drawn;
      uniforms.uOpacity.value = CONFIG.stops.opacity * Math.min(1, this.size);   // under 1 px they fade instead
    },
    refresh(pixelRatio) {
      const c = CONFIG.stops;
      drawn = Math.max(c.startSize, c.endSize, 1);   // the largest, scaled down from there
      const symbol = c.symbol?.layers?.length ? c.symbol : { layers: [{ icon: 'shape/circle', size: drawn, fill: c.color }] };
      const size = markerExtent(symbol, drawn) * 2 + 1;
      const ctx = canvas.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, SPRITE_PX, SPRITE_PX);
      ctx.setTransform(SPRITE_PX / size, 0, 0, SPRITE_PX / size, SPRITE_PX / 2, SPRITE_PX / 2);
      drawMarkers(ctx, symbol, { color: c.color, size: drawn, icons: ICONS });
      sprite.needsUpdate = true;
      pointSize = size * pixelRatio;
    },
  };
}
