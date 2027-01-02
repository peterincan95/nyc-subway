import * as THREE from 'three';
import './style.css';
import { CONFIG } from './config.js';
import { STRINGS } from './strings.js';
import { registerEffects } from './effects.js';
import { EFFECTS } from './symbol-effects.js';
import { loadData, pairsOf } from './data.js';
import { SHARED } from './symbolDraw.js';
import { createBasemap } from './basemap.js';
import { createBuildings } from './buildings.js';
import { GROUND, loadGroundMaps } from './groundMaps.js';
import { LIGHT, refreshLight } from './lighting.js';
import { SHADOW, createShadows } from './shadows.js';
import { updateDof } from './depthOfField.js';
import { createArcs } from './arcs.js';
import { createFireflies, refreshFireflyLook, updateFireflies, fireflyLook, showClass } from './fireflies.js';
import { createColumns } from './columns.js';
import { createStationCircles } from './stationCircles.js';
import { createLens } from './lens.js';
import { createStaticPass } from './staticPass.js';
import { createCameraRig } from './camera.js';
import { createControls } from './controls.js';
import { createStops } from './stops.js';
import { createStationPicker } from './stationPicker.js';
import { createStationLabels } from './stationLabels.js';
import { createStationPanel, stationLabel } from './stationPanel.js';

registerEffects(EFFECTS);
const loading = document.getElementById('loading');
const FOV = 40;

async function init() {
  const state = { day: 0, hour: CONFIG.startHour, view: CONFIG.startView, selected: -1, off: new Set() };   // day: index in meta.days; off: boroughs switched off in the legend
  const controls = createControls({ day: state.day, hour: state.hour, view: state.view, onTime: setTime, onView: setView, onBorough: setBorough });
  controls.refresh();
  const data = await loadData();
  const dayIds = data.meta.days.map((d) => d.id);
  state.day = Math.max(0, dayIds.indexOf(CONFIG.startDay));
  controls.setDays(dayIds, state.day);
  const { stations, maxStationRiders } = data.meta;

  // ---------- Renderer ----------
  const canvas = document.getElementById('scene');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.info.autoReset = false;
  const camera = new THREE.PerspectiveCamera(FOV, 1, 10, 1e6);
  const rig = createCameraRig(camera, canvas);

  let dirty = true;                  // the still layers need drawing again

  // ---------- Content: what only changes with the view, and the fireflies drawn every frame ----------
  const still = createStaticPass(renderer);
  const live = new THREE.Scene(), lens = createLens(renderer);
  live.add(still.quad);
  const basemap = createBasemap(data.land, data.coast, data.routes);
  const shadows = createShadows(renderer);
  const buildings = createBuildings(() => { dirty = true; }, shadows);
  still.scene.add(basemap.water, basemap.land, basemap.parks, basemap.coast, basemap.routes, buildings.group);
  const columns = createColumns(stations, maxStationRiders);
  still.scene.add(columns.group);
  shadows.scene.add(columns.casts);
  const circles = createStationCircles(stations, maxStationRiders, columns.mix);
  still.scene.add(circles.group);
  const stops = createStops(stations);
  still.scene.add(stops.points);
  const arcsGroup = new THREE.Group(), dotsGroup = new THREE.Group();   // the hours showing: at most two, while they change over
  still.scene.add(arcsGroup);
  live.add(dotsGroup);

  const stationData = new Float32Array(stations.length * 4);
  stations.forEach((s, i) => stationData.set([s.x, s.z, Math.max(0, CONFIG.fireflies.classes.findIndex((c) => c.id === s.borough)), s.y ?? 0], i * 4));
  const stationTexture = new THREE.DataTexture(stationData, stations.length, 1, THREE.RGBAFormat, THREE.FloatType);
  stationTexture.needsUpdate = true;

  // ---------- Hour and view ----------
  let hours = [];                    // { arcs, dots, from, to } , the newest last
  let hourClock = 1;                 // 0–1 through the change of hour
  let viewMix = state.view === 'stations' ? 1 : 0;   // 0 connections, 1 stations
  const drop = (h) => { h.arcs.dispose(); h.dots.dispose(); };

  async function setTime(day, hour) {
    state.day = day;
    state.hour = hour;
    circles.setValues(data.totals(day, hour));
    columns.setValues(data.totals(day, hour));
    columnClock = 0;
    await showConnections();
    data.preload(day, hour + 1);
    data.preload(day, hour - 1);
  }
  /** Select a station, or -1 for none: only its connections show */
  function select(i) {
    if (i === state.selected) { goTo(i); return; }
    SHARED.uSelect.value.set(state.selected, i);
    SHARED.uSelectMix.value = 0;
    state.selected = i;
    picker.setSelected(i);
    showConnections().then(() => { if (state.selected === i) goTo(i); }).catch(console.error);
  }
  /** Move the map to a station: the screen's centre, or on narrow screens the middle of what the panel leaves free */
  function goTo(i) {
    if (i < 0) return;
    const { x, y = 0, z } = stations[i], h = canvas.clientHeight;
    const box = document.getElementById('station').getBoundingClientRect(), covers = box.left < canvas.clientWidth / 2;
    const middle = covers ? (box.bottom + document.getElementById('corner').getBoundingClientRect().top) / 2 : h / 2;
    rig.moveTo({ x, y: y * CONFIG.land.exaggeration, z }, { x: 0, y: 1 - (2 * middle) / h });
  }
  const week = dayIds.flatMap((_, d) => data.day(d));
  const panel = createStationPanel({ stations, week, view: state.view, onSelect: select, onHour: (h) => controls.setHour(h) });
  const picker = createStationPicker(canvas, {
    stations, camera, onSelect: select, label: stationLabel,
    markerSize: (i) => (state.view === 'connections' ? stops.size : circles.size(i)),
    hitOther(x, y) {
      if (state.view !== 'stations') return -1;
      const at = [x, y, camera, canvas.clientWidth, canvas.clientHeight];
      return columns.pick(...at)?.station ?? circles.pick(...at);
    },
  });
  const labels = createStationLabels(document.getElementById('labels'), {
    stations, camera,
    weights: stations.map((_, i) => week.reduce((sum, t) => sum + t[i * 2] + t[i * 2 + 1], 0)),
    covering: (x, y) => (state.view === 'stations' ? columns.pick(x, y, camera, canvas.clientWidth, canvas.clientHeight)?.station ?? -1 : -1),
    radiusOf(i) {
      const marker = state.view === 'connections' ? stops.size / 2 : Math.max(circles.size(i) / 2, columns.grow.value > 0 ? columns.halfWidth() : 0);
      return i === state.selected ? Math.max(marker, picker.ringSize(i) / 2) : marker;
    },
  });

  /** Fade to the arcs and fireflies of the hour and station chosen */
  async function showConnections() {
    const { day, hour, selected } = state;
    const all = await data.pairs(day, hour), riderStep = data.riderStep(day, hour);
    if (state.day !== day || state.hour !== hour || state.selected !== selected) return;   // moved on while loading
    panel.show({ i: selected, hour, day: data.day(day), pairs: all, riderStep });
    const pairs = selected < 0 ? all : pairsOf(all, selected);
    const arcs = createArcs(pairs, stationTexture, riderStep, selected >= 0);
    const dots = createFireflies(pairs, stationTexture, riderStep, selected >= 0);
    arcs.refresh();
    dots.refresh();
    arcsGroup.add(arcs.group);
    dotsGroup.add(dots.points);
    // Keep only the hour that shows most, and fade it out from where it is
    hours.sort((a, b) => a.level - b.level);
    while (hours.length > 1) drop(hours.shift());
    for (const h of hours) { h.from = h.level; h.to = 0; }
    hours.push({ arcs, dots, from: 0, to: 1, level: 0 });
    hourClock = 0;
  }
  let columnClock = 1;
  function setView(view) { state.view = view; panel.setView(view); }
  function setBorough(id, on) { if (on) state.off.delete(id); else state.off.add(id); }

  const ease = (k) => k * k * (3 - 2 * k);
  /** 0–1 as the camera's tilt goes from one amount to another */
  const overTilt = (from, to) => ease(Math.max(0, Math.min(1, (rig.tiltAmount - from) / Math.max(to - from, 1e-3))));
  const step = (v, dt, time) => Math.min(1, v + dt / Math.max(time, 0.001));
  function animate(dt) {
    if (hourClock < 1) {
      hourClock = step(hourClock, dt, CONFIG.hourFade);
      for (const h of hours) h.level = h.from + (h.to - h.from) * ease(hourClock);
      if (hourClock === 1) { hours.filter((h) => h.to === 0).forEach(drop); hours = hours.filter((h) => h.to > 0); }
      dirty = true;
    }
    if (columnClock < 1) {
      columnClock = step(columnClock, dt, CONFIG.hourFade);
      columns.mix.value = ease(columnClock);
      dirty = true;
    }
    if (SHARED.uSelectMix.value < 1) { SHARED.uSelectMix.value = step(SHARED.uSelectMix.value, dt, CONFIG.selectFade); dirty = true; }
    const goal = state.view === 'stations' ? 1 : 0;
    if (viewMix !== goal) {
      const d = dt / Math.max(CONFIG.viewFade, 0.001);
      viewMix = goal > viewMix ? Math.min(1, viewMix + d) : Math.max(0, viewMix - d);
      dirty = true;
    }
    const classOn = SHARED.uClassOn.value;
    CONFIG.fireflies.classes.forEach((c, i) => {
      const to = state.off.has(c.id) ? 0 : 1;
      if (classOn[i] === to) return;
      const d = dt / Math.max(CONFIG.boroughFade, 0.001);
      classOn[i] = to ? Math.min(1, classOn[i] + d) : Math.max(0, classOn[i] - d);
      dirty = true;
    });
    const k = ease(viewMix);
    for (const h of hours) h.arcs.fade.value = h.dots.fade.value = h.level * (1 - k);
    columns.grow.value = k * overTilt(CONFIG.stations.riseStart, CONFIG.stations.riseEnd);
    circles.update(k * (1 - overTilt(CONFIG.stationCircles.shrinkStart, CONFIG.stationCircles.shrinkEnd)), rig.distance);
    stops.fade.value = 1 - k;
    stops.points.visible = shown.stops && k < 1;
    arcsGroup.visible = shown.arcs && k < 1;
    dotsGroup.visible = shown.fireflies && k < 1;
    columns.group.visible = shown.stations && k > 0;
    circles.group.visible = shown.stationCircles && k > 0;
  }

  // ---------- Settings (also run by the dev editor after each change) ----------
  const shown = { stops: true, arcs: true, fireflies: true, stations: true, stationCircles: true, labels: true };   // the editor's eye buttons
  function refresh() {
    refreshLight();
    renderer.setClearColor(LIGHT.uHaze.value);
    SHARED.uFog.value = CONFIG.fogAmount;
    SHARED.uEdgeFade.value.set(CONFIG.edgeFadeStart, Math.max(CONFIG.edgeFadeEnd, CONFIG.edgeFadeStart + 1));
    SHARED.uArcHeight.value = CONFIG.arcs.height;
    basemap.refresh();
    buildings.refresh();
    columns.refresh();
    circles.refresh();
    refreshFireflyLook();
    for (const h of hours) { h.arcs.refresh(); h.dots.refresh(); }
    controls.refresh();
    panel.refresh();
    labels.refresh();
    resize();
    stops.refresh(renderer.getPixelRatio());
    dirty = true;
  }
  function resize() {
    const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
    const pr = Math.min(window.devicePixelRatio, CONFIG.maxPixelRatio);
    if (renderer.getPixelRatio() !== pr) renderer.setPixelRatio(pr);
    const size = renderer.getSize(new THREE.Vector2());
    if (size.x !== w || size.y !== h) renderer.setSize(w, h, false);
    still.setSize(canvas.width, canvas.height);
    labels.setSize(w, h, pr);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    SHARED.uViewport.value.set(w, h);
    fireflyLook.uPixelRatio.value = pr;
    dirty = true;
  }

  // ---------- Loop ----------
  // Arcs drawn per frame: as many as keep the frame rate up on this computer
  let budget = CONFIG.arcBudget, ceiling = Infinity, drewStill = false;
  function tuneBudget(dt) {
    if (dt > 0.1) return;                       // a pause, not a slow frame
    if (dt > 0.024) { budget = Math.max(CONFIG.arcBudgetMin, budget * 0.9); ceiling = budget; }
    else if (dt < 0.0175) { ceiling *= 1.001; budget = Math.min(ceiling, 60000, budget * 1.02); }
  }
  const lastView = new THREE.Matrix4(), view = new THREE.Matrix4();
  const stats = { still: 0, frames: 0, cpu: 0, calls: 0, triangles: 0 };
  stats.budget = () => budget;
  const timer = new THREE.Timer();
  timer.connect(document);
  function frame(now) {
    const start = performance.now();
    timer.update(now);
    const dt = Math.min(timer.getDelta(), 0.1);
    rig.update(dt);
    animate(dt);
    camera.updateMatrixWorld();
    view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    // (the camera's damping creeps on for seconds, far below anything visible)
    if (view.elements.some((e, i) => Math.abs(e - lastView.elements[i]) > 1e-5 * Math.max(1, Math.abs(e)))) { lastView.copy(view); dirty = true; }
    SHARED.uZoomDistance.value = rig.distance;
    SHARED.uMpp.value = (2 * rig.distance * Math.tan(THREE.MathUtils.degToRad(FOV / 2))) / SHARED.uViewport.value.y;
    GROUND.uMppPer.value = SHARED.uMpp.value / rig.distance;
    stops.setZoom(rig.distance);
    updateDof(camera, rig.tiltAmount, rig.distance);
    updateFireflies(dt, rig.tiltAmount);
    picker.update();
    stops.setFlat(picker.flat);
    labels.update(dt, { distance: rig.distance, selected: state.selected, hovered: picker.hovered, visible: shown.labels });
    const smoothing = !dirty && still.samples < 1 + CONFIG.smoothFrames;
    if (!dirty && !smoothing && !dotsGroup.visible) return;     // nothing has changed
    renderer.info.reset();
    if (dirty || smoothing) {
      if (drewStill) tuneBudget(timer.getDelta());
      for (const h of hours) h.arcs.sample(budget / hours.length, smoothing ? still.samples : 0);
      if (!smoothing) {
        GROUND.uEye.value.copy(camera.position);
        const tall = SHADOW.uShadowTall.value = columns.castShadows();
        shadows.update(camera, rig.distance, LIGHT.uSunDir.value, tall ? CONFIG.stations.maxHeight : 0);
        buildings.update(camera);
        if (!buildings.group.visible) for (const c of shadows.scene.children) if (c !== columns.casts) c.visible = false;
        if (buildings.group.visible || tall) shadows.render(); else SHADOW.uShadowOn.value.set(0, 0);
      }
      SHADOW.uShadowTurn.value = smoothing ? still.samples : 0;
      still.render(camera, smoothing);
      stats.still++;
      drewStill = true;
    } else drewStill = false;
    dirty = false;
    renderer.render(live, camera);
    lens.render(camera);
    stats.frames++;
    stats.calls = renderer.info.render.calls;
    stats.triangles = renderer.info.render.triangles;
    stats.cpu += (performance.now() - start - stats.cpu) * 0.1;
  }

  refresh();
  loadGroundMaps(() => { dirty = true; }).catch(console.error);
  new ResizeObserver(resize).observe(canvas);
  await setTime(state.day, state.hour);
  hourClock = columnClock = 1 - 1e-6;             // the first hour shows at once
  renderer.setAnimationLoop(frame);
  loading.hidden = true;

  // ---------- Dev editor (dev server only; not in builds) ----------
  if (import.meta.env.DEV) {
    window.__viz = { shown, select, shadows, buildings, basemap, CONFIG, renderer, rig, camera, state, stats, frame, still, live, refresh, data, get hours() { return hours; } };
    const { registerEditor } = await import('./devEditor.js');
    registerEditor({
      refresh, rig, camera, canvas, columns, circles, labels, state, stats, renderer, shown,
      redraw: () => { dirty = true; },
      showClass,
      groups: { ...basemap, buildings: buildings.group },
      basemap, buildings,
      counts: () => ({ arcs: hours.at(-1)?.arcs.drawn ?? 0, fireflies: hours.at(-1)?.dots.count ?? 0 }),
    });
  }
}

init().catch((err) => {
  console.error(err);
  loading.hidden = false;
  loading.textContent = STRINGS.loadError;
});
