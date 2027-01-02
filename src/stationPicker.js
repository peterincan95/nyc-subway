// Hovering a station names it, clicking selects it, clicking empty map (or Esc) clears it.
// Rings and the name are HTML over the map, placed each frame.
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { FACING, lieFlat } from './ground.js';

const REACH = 14;          // px from a station that still counts as on it
const REACH_TOUCH = 24;
const CLICK_MOVE = 5;      // px a press may move and still be a click

/**
 * hitOther(x, y): a station under the pointer by other means (its columns), or -1.
 * markerSize(i): px, the station's marker now: its ring and reach grow to fit a large one
 */
export function createStationPicker(canvas, { stations, camera, hitOther, markerSize, onSelect, label }) {
  const $ = (id) => document.getElementById(id);
  const hoverRing = $('ring-hover'), selectRing = $('ring-select'), tip = $('station-tip');
  const p = new THREE.Vector3();
  let hovered = -1, selected = -1, pointer = null, press = null;

  const project = (i) => {
    p.set(stations[i].x, (stations[i].y ?? 0) * CONFIG.land.exaggeration, stations[i].z).project(camera);
    return p.z > 1 ? null : { x: (p.x * 0.5 + 0.5) * canvas.clientWidth, y: (0.5 - p.y * 0.5) * canvas.clientHeight };
  };
  function stationAt(x, y, reach) {
    let best = -1, near = Infinity;
    for (let i = 0; i < stations.length; i++) {
      const at = project(i);
      if (!at) continue;
      const d = Math.hypot(at.x - x, at.y - y);
      if (d < near && d < Math.max(reach, markerSize(i) / 2)) { near = d; best = i; }
    }
    return best >= 0 ? best : hitOther(x, y);
  }
  const editing = () => document.body.dataset.devEditorMode;
  const at = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'touch') pointer = at(e);
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > CLICK_MOVE) press.moved = true;
  });
  canvas.addEventListener('pointerleave', () => { pointer = null; });
  // Capture: OrbitControls handles the same presses
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') pointer = at(e);
    press = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY, moved: false } : null;
  }, { capture: true });
  canvas.addEventListener('pointercancel', () => { press = null; });
  canvas.addEventListener('pointerup', (e) => {
    const click = press && !press.moved && e.isPrimary;
    press = null;
    if (!click || editing()) return;
    const { x, y } = at(e);
    onSelect(stationAt(x, y, e.pointerType === 'touch' ? REACH_TOUCH : REACH));
    pointer = null;            // the map moves to the station: name none on the way, until the pointer moves
  });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && selected >= 0 && !editing()) onSelect(-1); });

  const ringSize = (i) => Math.max(22, markerSize(i) + 12);
  const place = (el, pos, turn = FACING) => {
    el.hidden = !pos;
    if (pos) el.style.transform = `matrix(${turn.map((v) => v.toFixed(4))}, ${pos.x.toFixed(1)}, ${pos.y.toFixed(1)})`;
  };

  return {
    setSelected(i) { selected = i; },
    get hovered() { return hovered; },
    ringSize,
    flat: FACING,                            // how the selected station's ring and marker are turned
    update() {
      const on = pointer && !press?.moved && !editing() ? stationAt(pointer.x, pointer.y, REACH) : -1;
      if (on !== hovered) {
        hovered = on;
        canvas.style.cursor = on >= 0 ? 'pointer' : '';
        if (on >= 0) tip.replaceChildren(...label(stations[on]));
      }
      for (const [ring, i] of [[hoverRing, hovered], [selectRing, selected]]) {
        if (i >= 0) ring.style.setProperty('--size', `${ringSize(i).toFixed(1)}px`);
      }
      const pos = hovered >= 0 ? project(hovered) : null;
      place(hoverRing, hovered === selected ? null : pos);
      place(tip, pos);
      if (pos) tip.classList.toggle('left', pos.x + tip.offsetWidth + 24 > canvas.clientWidth);
      const on3d = selected >= 0 && CONFIG.stops.flatSelected;
      this.flat = on3d ? lieFlat(camera, stations[selected], canvas.clientWidth, canvas.clientHeight) : FACING;
      place(selectRing, selected >= 0 ? project(selected) : null, this.flat);
    },
  };
}
