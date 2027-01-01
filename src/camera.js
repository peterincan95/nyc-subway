import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CONFIG } from './config.js';

// Map-style camera:
//   wheel / pinch          zoom toward the centre of the view
//   left-drag / 1 finger   pan across the ground
//   right-drag / 2-finger twist   orbit (azimuth only) around the point at the centre of the view
// Tilt is never user-controlled: it follows zoom, from top-down when zoomed out to
// CONFIG.tiltMax degrees off vertical when zoomed in. Heading is free when zoomed in, but the
// allowed range narrows as the camera flattens out, so the top-down overview is always
// north-up. Zoom is slow at both ends of the range and fastest around the tilt transition,
// and the mouse wheel has momentum: a flick keeps zooming briefly and eases to a stop. The ground is flat
// (y = 0) and near/far planes follow the zoom distance. From ../oshkosh/src/camera.js.

const smoothstep = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

export function createCameraRig(camera, domElement) {
  const controls = new OrbitControls(camera, domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.screenSpacePanning = false;       // pan along the ground plane
  controls.zoomSpeed = CONFIG.zoomSpeed;
  controls.minDistance = CONFIG.minZoomDistance;
  controls.maxDistance = CONFIG.maxZoomDistance;
  controls.mouseButtons = {
    LEFT: THREE.MOUSE.PAN,
    MIDDLE: THREE.MOUSE.DOLLY,
    RIGHT: THREE.MOUSE.ROTATE,
  };
  // One finger pans through OrbitControls; two-finger gestures (pinch, twist) are handled below,
  // so OrbitControls does nothing with two fingers (an unknown mode leaves it idle)
  controls.touches = {
    ONE: THREE.TOUCH.PAN,
    TWO: -1,
  };

  // 0 = top-down (zoomed out), 1 = full tilt (zoomed in)
  const tiltAmountFor = (d) => 1 - smoothstep(CONFIG.tiltFullDistance, CONFIG.tiltStartDistance, d);

  // Heading: free while tilted more than northLockTilt. Below that the user can't rotate and
  // the heading swings back to north on its own, as a critically damped spring that settles
  // in about CONFIG.northReorientTime seconds (time-based, so it doesn't depend on how fast
  // the user zooms). Zooming back in mid-swing hands control back where it stopped.
  let northVel = 0;
  function applyTilt(dt = 0) {
    const tilt = tiltAmountFor(controls.getDistance());
    const phi = THREE.MathUtils.degToRad(CONFIG.tiltMax) * tilt;
    controls.minPolarAngle = phi;
    controls.maxPolarAngle = phi;

    const locked = tilt < CONFIG.northLockTilt;
    controls.enableRotate = !locked;
    if (!locked) {
      northVel = 0;
      controls.minAzimuthAngle = -Infinity;
      controls.maxAzimuthAngle = Infinity;
      return;
    }
    let az = controls.getAzimuthalAngle();
    if (dt > 0) {
      const w = 4.7 / Math.max(CONFIG.northReorientTime, 0.05);   // ~99% settled in that time
      northVel += (-w * w * az - 2 * w * northVel) * dt;
      az += northVel * dt;
      if (Math.abs(az) < 1e-4 && Math.abs(northVel) < 1e-3) { az = 0; northVel = 0; }
    }
    controls.minAzimuthAngle = az;
    controls.maxAzimuthAngle = az;
  }

  // Zoom speed by distance: CONFIG.zoomSpeed at the centre of the tilt transition (measured
  // on a log scale), easing down to zoomSpeedEnds × that at the min and max zoom distances
  function zoomSpeedFor(d) {
    const lmin = Math.log(CONFIG.minZoomDistance);
    const lmax = Math.log(Math.max(CONFIG.maxZoomDistance, CONFIG.minZoomDistance * 1.01));
    const lpeak = THREE.MathUtils.clamp(
      (Math.log(CONFIG.tiltStartDistance) + Math.log(CONFIG.tiltFullDistance)) / 2, lmin, lmax);
    const l = Math.log(d);
    const ramp = l < lpeak ? smoothstep(lmin, lpeak, l) : 1 - smoothstep(lpeak, lmax, l);
    return CONFIG.zoomSpeed * (CONFIG.zoomSpeedEnds + (1 - CONFIG.zoomSpeedEnds) * ramp);
  }

  // ---- Wheel zoom with momentum ----
  // Wheel events add to a zoom velocity (in log-distance per second, scaled by the zoom-speed
  // ramp) that decays with time constant CONFIG.zoomMomentum. One notch moves about as far
  // as OrbitControls' own wheel zoom did. Listening in the capture phase lets this handler
  // replace OrbitControls' wheel zoom while keeping its middle-drag dolly.
  const NOTCH_LOG = Math.log(1 / 0.95);          // OrbitControls: one 100 px notch at speed 1
  let zoomVel = 0;
  domElement.addEventListener('wheel', (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    const px = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 600 : 1);
    const tau = Math.max(CONFIG.zoomMomentum, 0.01);
    zoomVel += (px / 100) * NOTCH_LOG / tau;
  }, { capture: true, passive: false });

  const offset = new THREE.Vector3();
  function applyZoomMomentum(dt) {
    if (zoomVel === 0 || dt <= 0) return;
    const d = controls.getDistance();
    const minD = CONFIG.minZoomDistance;
    const maxD = Math.max(CONFIG.maxZoomDistance, minD);
    let next = d * Math.exp(zoomVel * zoomSpeedFor(d) * dt);
    if (next <= minD || next >= maxD) { next = THREE.MathUtils.clamp(next, minD, maxD); zoomVel = 0; }
    offset.copy(camera.position).sub(controls.target).setLength(next);
    camera.position.copy(controls.target).add(offset);
    zoomVel *= Math.exp(-dt / Math.max(CONFIG.zoomMomentum, 0.01));
    if (Math.abs(zoomVel) < 1e-3) zoomVel = 0;
  }

  // Place the camera: target on the ground, at the given distance, tilt from zoom
  const start = new THREE.Vector3(CONFIG.startTarget.x, 0, CONFIG.startTarget.z);
  controls.target.copy(start);
  const d0 = CONFIG.startZoomDistance;
  const phi0 = THREE.MathUtils.degToRad(CONFIG.tiltMax) * tiltAmountFor(d0);
  const az0 = 0;                                   // north-up
  camera.position.copy(start).add(new THREE.Vector3().setFromSphericalCoords(d0, phi0, az0));
  applyTilt();
  controls.update();


  // Move the camera around the current target, keeping tilt tied to zoom
  const sph = new THREE.Spherical();
  function placeCamera(distance, azimuthRad) {
    const phi = THREE.MathUtils.degToRad(CONFIG.tiltMax) * tiltAmountFor(distance);
    sph.set(distance, Math.max(phi, 1e-6), azimuthRad);
    camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(sph));
    camera.lookAt(controls.target);
  }

  // ---- Touch gestures ----
  // Two fingers: the change in their spacing zooms (CONFIG.touchZoomSpeed 1 = the map follows
  // the fingers) and the change in their angle turns the heading (a twist), both about the
  // centre of the view. One finger pans (OrbitControls).
  const touches = new Map();         // pointerId -> { x, y, x0, y0 }
  let pair = null;                   // last { dist, angle } of the two touches
  let pinchLog = 0;                  // pending zoom, log of the distance factor
  let twist = 0;                     // pending heading change, radians
  const measure = () => {
    const [a, b] = [...touches.values()];
    return { dist: Math.max(Math.hypot(b.x - a.x, b.y - a.y), 1), angle: Math.atan2(b.y - a.y, b.x - a.x) };
  };
  const resetPair = () => { pair = touches.size === 2 ? measure() : null; };
  domElement.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    resetPair();
  }, { capture: true });
  domElement.addEventListener('pointermove', (e) => {
    const t = touches.get(e.pointerId);
    if (!t) return;
    t.x = e.clientX;
    t.y = e.clientY;
    if (touches.size === 2 && pair) {
      const now = measure();
      pinchLog += Math.log(pair.dist / now.dist) * CONFIG.touchZoomSpeed;
      twist += Math.atan2(Math.sin(now.angle - pair.angle), Math.cos(now.angle - pair.angle)) * CONFIG.touchTwistSpeed;
      pair = now;
    }
  }, { capture: true });
  const lift = (e) => {
    if (!touches.delete(e.pointerId)) return;
    resetPair();
  };
  domElement.addEventListener('pointerup', lift, { capture: true });
  domElement.addEventListener('pointercancel', lift, { capture: true });

  function applyTouch() {
    if (pinchLog === 0 && twist === 0) return;
    const minD = CONFIG.minZoomDistance;
    const dist = THREE.MathUtils.clamp(controls.getDistance() * Math.exp(pinchLog), minD, Math.max(CONFIG.maxZoomDistance, minD));
    // Twisting clockwise turns the map clockwise; no turning while the overview is north-locked
    const canTurn = tiltAmountFor(dist) >= CONFIG.northLockTilt;
    const az = controls.getAzimuthalAngle() + (canTurn ? twist : 0);
    pinchLog = 0;
    twist = 0;
    placeCamera(dist, az);
  }

  // ---- Move to a place ----
  // Slides the map until a point sits at some spot of the screen, without changing the zoom or
  // heading. Worked out afresh each frame, so zooming meanwhile is fine; pressing the map stops it.
  let move = null;                   // { point, screen, from, t }
  const ray = new THREE.Vector3(), goal = new THREE.Vector3();
  domElement.addEventListener('pointerdown', () => { move = null; }, { capture: true });
  function applyMove(dt) {
    if (!move) return;
    move.t = Math.min(1, move.t + dt / Math.max(CONFIG.moveTime, 0.001));
    camera.updateMatrixWorld();
    // Where the screen's spot meets the ground at the point's height: it has to go to the point
    ray.set(move.screen.x, move.screen.y, 0.5).unproject(camera).sub(camera.position);
    const k = (move.point.y - camera.position.y) / ray.y;
    goal.copy(move.point).sub(camera.position).addScaledVector(ray, -k).add(controls.target).setY(0);
    goal.lerpVectors(move.from, goal, smoothstep(0, 1, move.t)).sub(controls.target);
    controls.target.add(goal);
    camera.position.add(goal);
    if (move.t === 1) move = null;
  }

  function update(dt) {
    controls.zoomSpeed = zoomSpeedFor(controls.getDistance());
    controls.rotateSpeed = CONFIG.orbitSpeed;
    controls.minDistance = CONFIG.minZoomDistance;
    controls.maxDistance = Math.max(CONFIG.maxZoomDistance, CONFIG.minZoomDistance);
    applyZoomMomentum(dt);
    applyTouch();
    applyTilt(dt);
    controls.update();
    applyMove(dt);

    // Keep the target within reach of the city
    const t = controls.target;
    const r = Math.hypot(t.x, t.z);
    if (r > CONFIG.panLimit) {
      const k = CONFIG.panLimit / r;
      camera.position.x += t.x * k - t.x;
      camera.position.z += t.z * k - t.z;
      t.x *= k;
      t.z *= k;
    }

    // Depth range scaled to the zoom: plenty of precision close up, horizon when tilted
    const d = controls.getDistance();
    const near = Math.max(1, d * CONFIG.nearPlaneFactor);
    const far = d * CONFIG.farPlaneFactor;
    if (Math.abs(near - camera.near) > camera.near * 0.01 || Math.abs(far - camera.far) > camera.far * 0.01) {
      camera.near = near;
      camera.far = far;
      camera.updateProjectionMatrix();
    }
  }

  return {
    controls,
    update,
    /** Bring a point (m) to a spot of the screen, -1 to 1 each way: { x: 0, y: 0 } is the centre */
    moveTo(point, screen = { x: 0, y: 0 }) { move = { point: new THREE.Vector3().copy(point), screen, from: controls.target.clone(), t: 0 }; },
    setDistance(d) { placeCamera(d, controls.getAzimuthalAngle()); },
    get tiltAmount() { return tiltAmountFor(controls.getDistance()); },
    get distance() { return controls.getDistance(); },
    get azimuth() { return controls.getAzimuthalAngle(); },
    get zoomSpeed() { return controls.zoomSpeed; },
  };
}
