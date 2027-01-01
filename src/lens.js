// The camera's lens, over the finished picture: chromatic aberration and a vignette, as in
// ../globe-visual (CONFIG.lens). The canvas is copied to a texture and drawn back through it, so
// everything before it stays as it is. With both at 0 it does nothing.
import * as THREE from 'three';
import { CONFIG } from './config.js';

const MAX_STEPS = 32;

export function createLens(renderer) {
  const material = new THREE.ShaderMaterial({
    uniforms: { uPicture: { value: null }, uAspect: { value: 1 }, uSteps: { value: 8 }, uEdges: { value: new THREE.Vector3() } },
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D uPicture;    // as on the screen: sRGB
      uniform float uAspect;
      uniform int uSteps;
      uniform vec3 uEdges;           // aberration, vignette, vignette softness
      varying vec2 vUv;
      // Dispersion: samples along a line out from the middle, each tinted by its place in a rainbow,
      // red outermost. Each channel's tints add up to one, so only edges get fringes
      vec3 spectrum(float t) {
        vec3 d = (t - vec3(0.12, 0.5, 0.88)) / vec3(0.26, 0.22, 0.26);
        return exp(-d * d);
      }
      void main() {
        vec2 off = vUv - 0.5;
        vec2 corner = off * vec2(uAspect, 1.0) / length(vec2(uAspect, 1.0)) * 2.0;   // length 1 at the corners
        float r2 = dot(corner, corner);
        vec3 c;
        if (uEdges.x > 0.0) {
          vec2 shift = off * uEdges.x * r2 * 2.0;
          vec3 sum = vec3(0.0), weight = vec3(0.0);
          for (int i = 0; i < ${MAX_STEPS}; i++) {
            if (i >= uSteps) break;
            float t = (float(i) + 0.5) / float(uSteps);
            vec3 w = spectrum(t);
            sum += texture2D(uPicture, vUv + shift * (1.0 - 2.0 * t)).rgb * w;
            weight += w;
          }
          c = sum / weight;
        } else c = texture2D(uPicture, vUv).rgb;
        float light = 1.0 - uEdges.y * smoothstep(1.0 - uEdges.z, 1.15, sqrt(r2));
        gl_FragColor = vec4(c * pow(max(light, 0.0), 1.0 / 2.2), 1.0);
      }`,
  });
  const quad = new THREE.Mesh(new THREE.BufferGeometry(), material);
  quad.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  quad.geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
  quad.frustumCulled = false;
  const scene = new THREE.Scene().add(quad);
  let picture = null;

  return {
    /** After the picture is drawn on the canvas */
    render(camera) {
      const { chromaticAberration, dispersionSteps, vignette, vignetteSoftness } = CONFIG.lens;
      if (chromaticAberration <= 0 && vignette <= 0) return;
      const { width, height } = renderer.domElement;
      if (picture?.image.width !== width || picture.image.height !== height) {
        picture?.dispose();
        picture = new THREE.FramebufferTexture(width, height);
        picture.minFilter = picture.magFilter = THREE.LinearFilter;
        material.uniforms.uPicture.value = picture;
      }
      renderer.copyFramebufferToTexture(picture);
      material.uniforms.uAspect.value = width / height;
      material.uniforms.uSteps.value = Math.round(Math.min(MAX_STEPS, Math.max(3, dispersionSteps)));
      material.uniforms.uEdges.value.set(chromaticAberration, vignette, vignetteSoftness);
      renderer.autoClear = false;
      renderer.render(scene, camera);
      renderer.autoClear = true;
    },
  };
}
