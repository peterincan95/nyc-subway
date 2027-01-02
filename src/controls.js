// The day and hour steppers, view toggle and legend
import { CONFIG } from './config.js';
import { STRINGS } from './strings.js';

const $ = (id) => document.getElementById(id);

export const hourText = (h) => (h < 12 ? STRINGS.hour.am : STRINGS.hour.pm).replace('{hour}', h % 12 || 12);

export function createControls({ day, hour, view, onTime, onView, onBorough }) {
  const steppers = [
    ['day-prev', 'previousDay', -24], ['day-next', 'nextDay', 24],
    ['hour-prev', 'previousHour', -1], ['hour-next', 'nextHour', 1],
  ].map(([id, copy, hours]) => ({ button: $(id), copy, hours }));
  const radios = [...document.querySelectorAll('input[name="view"]')];
  let days = [];                     // ids, once the data has loaded

  const canStep = (hours) => days.length * 24 > Math.abs(hours);      // not before the data loads, nor a day on with only one
  function show() {
    $('day-full').textContent = days.length ? STRINGS.fullDays[days[day]] : '';
    $('day-short').textContent = days.length ? STRINGS.days[days[day]] : '';   // style.css shows one of them
    $('hour-text').textContent = hourText(hour);
    for (const s of steppers) s.button.disabled = !canStep(s.hours);
    for (const r of radios) r.checked = r.value === view;
    $('legend').hidden = view !== 'stations';
    $('legend-boroughs').hidden = view !== 'connections';
  }
  /** Move the time by some hours: past midnight is the next day, and the last day runs on to the first */
  function step(hours) {
    if (!canStep(hours)) return;
    const week = days.length * 24, t = (day * 24 + hour + hours + week) % week;
    day = Math.floor(t / 24);
    hour = t % 24;
    show();
    onTime(day, hour);
  }
  for (const s of steppers) s.button.addEventListener('click', () => step(s.hours));
  for (const r of radios) r.addEventListener('change', () => { view = r.value; show(); onView(view); });
  // Left and right arrow keys step the hour from anywhere but a control that uses them itself
  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || document.body.dataset.devEditorMode) return;
    if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    if (e.key === 'ArrowLeft') step(-1);
    if (e.key === 'ArrowRight') step(1);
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

  // Each stepper is as wide as its widest text, so the arrows stay put as it changes (style.css)
  const reserve = (id, texts) => { $(id).dataset.widest = texts.join('\n'); };

  return {
    /** The days there is data for, by id, and the one to start on */
    setDays(ids, start) { days = ids; day = start; show(); },
    /** Go to an hour of the day showing */
    setHour(h) { if (h !== hour) step(h - hour); },
    refresh() {
      boroughLegend();
      document.title = STRINGS.pageTitle;
      for (const el of document.querySelectorAll('[data-copy]')) {
        el.textContent = el.dataset.copy.split('.').reduce((o, k) => o[k], STRINGS);
      }
      $('views').setAttribute('aria-label', STRINGS.views.label);
      for (const s of steppers) s.button.setAttribute('aria-label', STRINGS.steps[s.copy]);
      for (const c of CONFIG.stations.classes) $(`swatch-${c.id}`).style.background = c.color;
      reserve('day-full', Object.values(STRINGS.fullDays));
      reserve('day-short', Object.values(STRINGS.days));
      reserve('hour-text', Array.from({ length: 24 }, (_, h) => hourText(h)));
      show();
    },
  };
}
