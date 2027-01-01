// A small marker on the ground at every station, so there's something to point at in the
// connections view
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { EVERYWHERE, SHARED } from './symbolDraw.js';
import { drawMarkers, markerExtent } from './symbol.js';
import { ICONS } from './icons.js';

const SPRITE_PX = 64;

export function createStops(stations) {
  const canvas = Object.assign(document.createElement('canvas'), { width: SPRITE_PX, height: SPRITE_PX });
  const sprite = new THREE.CanvasTexture(canvas);
  sprite.premultiplyAlpha = true;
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

  return {
    points,
    fade: uniforms.uFade,
    refresh(pixelRatio) {
      const c = CONFIG.stops;
      const symbol = c.symbol?.layers?.length ? c.symbol : { layers: [{ icon: 'shape/circle', size: c.size, fill: c.color }] };
      const size = markerExtent(symbol, c.size) * 2 + 1;
      const ctx = canvas.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, SPRITE_PX, SPRITE_PX);
      ctx.setTransform(SPRITE_PX / size, 0, 0, SPRITE_PX / size, SPRITE_PX / 2, SPRITE_PX / 2);
      drawMarkers(ctx, symbol, { color: c.color, size: c.size, icons: ICONS });
      sprite.needsUpdate = true;
      uniforms.uSize.value = size * pixelRatio;
      uniforms.uOpacity.value = c.opacity;
    },
  };
}
