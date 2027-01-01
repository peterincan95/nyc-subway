// A station's riders in each hour of the day, as a line. Styled in style.css (.day).
// The SVG stretches to the panel's width; text and dots are HTML on top, so they don't.
import { STRINGS } from './strings.js';
import { hourText } from './controls.js';

const HOUR_LABELS = [0, 6, 12, 18];
const compact = new Intl.NumberFormat('en-US', { notation: 'compact' });
const x = (hour) => (hour / 23) * 100;       // %

const el = (tag, className, ...children) => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  e.append(...children);
  return e;
};

/** A round step that fits at most three times under max, give or take */
function niceStep(max) {
  const raw = Math.max(1, max / 3), mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, ...(mag >= 10 ? [2.5] : []), 5, 10].find((m) => m * mag >= raw) * mag;
}

/** values: riders in each of the 24 hours; hour: the one showing; format: a rider count as text */
export function dayChart(values, hour, format) {
  const max = Math.max(...values), step = niceStep(max);
  const top = Math.max(1, Math.ceil(max / step)) * step;
  const y = (n) => 100 - (n / top) * 100;    // %
  const at = (className, left, topPct) => {
    const e = el('i', className);
    if (left != null) e.style.left = `${left}%`;
    if (topPct != null) e.style.top = `${topPct}%`;
    return e;
  };

  const plot = el('div', 'plot');
  plot.setAttribute('role', 'img');
  plot.setAttribute('aria-label', STRINGS.station.byHour);
  for (let n = 0; n <= top; n += step) {
    const line = at('grid', null, y(n));
    line.append(el('span', '', compact.format(n)));
    plot.append(line);
  }
  for (const h of HOUR_LABELS) {
    const label = el('span', 'tick', hourText(h));
    label.style.left = `${x(h)}%`;
    plot.append(label);
  }
  const points = [...values].map((n, h) => `${x(h)},${y(n)}`).join(' ');
  plot.insertAdjacentHTML('beforeend', `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="${points}" /></svg>`);
  plot.append(at('now', x(hour)), at('dot', x(hour), y(values[hour])));

  // Hovering reads out the nearest hour, in the heading's row
  const readout = el('span', 'readout'), cursor = at('cursor'), dot = at('dot hover');
  cursor.hidden = dot.hidden = true;
  plot.append(cursor, dot);
  plot.addEventListener('pointermove', (e) => {
    const r = plot.getBoundingClientRect();
    const h = Math.max(0, Math.min(23, Math.round(((e.clientX - r.left) / r.width) * 23)));
    cursor.style.left = dot.style.left = `${x(h)}%`;
    dot.style.top = `${y(values[h])}%`;
    cursor.hidden = dot.hidden = false;
    readout.replaceChildren(hourText(h), el('b', '', format(values[h])));
  });
  plot.addEventListener('pointerleave', () => {
    cursor.hidden = dot.hidden = true;
    readout.replaceChildren();
  });

  return el('section', 'day', el('header', '', el('h3', '', STRINGS.station.byHour), readout), plot);
}
