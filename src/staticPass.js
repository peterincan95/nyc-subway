// Everything that only changes with the view (basemap, arcs, columns) is drawn into a texture,
// and redrawn only when the camera moves or something in it changes. Other frames copy the
// texture to the screen and draw the fireflies over it, so a heavier basemap costs nothing
// while the camera is still. Its depth is copied too: fireflies go behind anything solid.
//
// Smooth edges: no MSAA (on half floats it took 10 times as long on an integrated GPU, and
// crashed the page). Once nothing changes, the layers are drawn a few more times, one per
// frame, each shifted by part of a pixel, and averaged.
import * as THREE from 'three';

export function createStaticPass(renderer) {
  const scene = new THREE.Scene();
  const composite = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: null }, uDepth: { value: null } },
    depthFunc: THREE.AlwaysDepth,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D uColor;
      uniform highp sampler2D uDepth;
      varying vec2 vUv;
      void main() {
        gl_FragColor = vec4(texture2D(uColor, vUv).rgb, 1.0);
        gl_FragDepth = texture2D(uDepth, vUv).r;
        #include <colorspace_fragment>
      }`,
  });
  const quad = new THREE.Mesh(new THREE.BufferGeometry(), composite);
  quad.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  quad.geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
  quad.frustumCulled = false;
  quad.renderOrder = -1;
  let target = null, average = null;
  let samples = 0;
  const blend = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: null }, uWeight: { value: 1 } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    vertexShader: composite.vertexShader,
    fragmentShader: `
      uniform sampler2D uColor;
      uniform float uWeight;
      varying vec2 vUv;
      void main() { gl_FragColor = vec4(texture2D(uColor, vUv).rgb, uWeight); }`,
  });
  const blendQuad = new THREE.Mesh(quad.geometry, blend);
  blendQuad.frustumCulled = false;
  const blendScene = new THREE.Scene().add(blendQuad);
  // Halton sequence: spreads the shifts evenly, whatever their number
  const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

  return {
    scene,
    quad,            // goes in the scene drawn to the screen
    get samples() { return samples; },
    setSize(w, h) {
      if (target && target.width === w && target.height === h) return;
      for (const t of [target, average]) { t?.depthTexture?.dispose(); t?.dispose(); }
      // Half floats: very faint arcs still add up
      target = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) });
      average = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
      composite.uniforms.uDepth.value = target.depthTexture;
      blend.uniforms.uColor.value = target.texture;
    },
    /** Draw the layers. more: nothing has changed, add a shifted sample to the average. */
    render(camera, more = false) {
      const { width: w, height: h } = target;
      samples = more ? samples + 1 : 1;
      if (more) camera.setViewOffset(w, h, halton(samples, 2) - 0.5, halton(samples, 3) - 0.5, w, h);
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, camera);
      if (more) {
        camera.clearViewOffset();
        // The first shifted sample replaces the average, the rest join it
        blend.uniforms.uWeight.value = 1 / (samples - 1);
        renderer.setRenderTarget(average);
        renderer.autoClear = false;
        renderer.render(blendScene, camera);
        renderer.autoClear = true;
      }
      composite.uniforms.uColor.value = more ? average.texture : target.texture;
      renderer.setRenderTarget(null);
    },
  };
}
