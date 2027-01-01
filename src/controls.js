// The view toggle, hour stepper and legend
import { CONFIG } from './config.js';
import { STRINGS } from './strings.js';

const $ = (id) => document.getElementById(id);

export const hourText = (h) => (h < 12 ? STRINGS.hour.am : STRINGS.hour.pm).replace('{hour}', h % 12 || 12);

export function createControls({ hour, view, onHour, onView, onBorough }) {
  const slider = $('hour'), prev = $('hour-prev'), next = $('hour-next'), text = $('hour-text');
  const radios = [...document.querySelectorAll('input[name="view"]')];

  function show() {
    slider.value = hour;
    slider.setAttribute('aria-valuetext', hourText(hour));
    slider.style.setProperty('--at', hour / 23);
    text.textContent = hourText(hour);
    prev.disabled = hour === 0;
    next.disabled = hour === 23;
    for (const r of radios) r.checked = r.value === view;
    $('legend').hidden = view !== 'stations';
    $('legend-boroughs').hidden = view !== 'connections';
  }
  function setHour(h) {
    h = Math.max(0, Math.min(23, h));
    if (h === hour) return;
    hour = h;
    show();
    onHour(h);
  }
  slider.addEventListener('input', () => setHour(Number(slider.value)));
  prev.addEventListener('click', () => setHour(hour - 1));
  next.addEventListener('click', () => setHour(hour + 1));
  for (const r of radios) r.addEventListener('change', () => { view = r.value; show(); onView(view); });
  // Arrow keys step the hour from anywhere but a control that uses them itself
  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || document.body.dataset.devEditorMode) return;
    if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    if (e.key === 'ArrowLeft') setHour(hour - 1);
    if (e.key === 'ArrowRight') setHour(hour + 1);
  });

  // Boroughs of destination, in the connections view: each switches its arcs and fireflies on and off
  const off = new Set();
  function boroughLegend() {
    const span = (copy, className = '') => Object.assign(document.createElement('span'), { className, textContent: copy.split('.').reduce((o, k) => o[k], STRINGS) });
    $('legend-boroughs').replaceChildren(span('legend.destination', 'heading'), ...CONFIG.fireflies.classes.map((c) => {
      const key = Object.assign(document.createElement('button'), { type: 'button', className: 'key' });
      key.append(document.createElement('i'), span(`boroughs.${c.id}`));
      key.style.setProperty('--color', c.color);
      key.setAttribute('aria-pressed', !off.has(c.id));
      key.addEventListener('click', () => {
        const on = off.delete(c.id);
        if (!on) off.add(c.id);
        key.setAttribute('aria-pressed', on);
        onBorough(c.id, on);
      });
      return key;
    }));
  }

  return {
    refresh() {
      boroughLegend();
      document.title = STRINGS.pageTitle;
      for (const el of document.querySelectorAll('[data-copy]')) {
        el.textContent = el.dataset.copy.split('.').reduce((o, k) => o[k], STRINGS);
      }
      $('views').setAttribute('aria-label', STRINGS.views.label);
      slider.setAttribute('aria-label', STRINGS.hour.label);
      for (const [b, label] of [[prev, STRINGS.hour.previous], [next, STRINGS.hour.next]]) { b.setAttribute('aria-label', label); b.title = label; }
      for (const c of CONFIG.stations.classes) $(`swatch-${c.id}`).style.background = c.color;
      show();
    },
  };
}
