// A station's or the network's riders in each hour of the day, a line per series. Styled in style.css (.day).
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

/** series: [{ color, values, peak }], values being riders in each of the 24 hours and peak the most in any hour of the week, which sets the scale; hour: the one showing; format: a rider count as text; onHour: an hour was clicked */
export function dayChart(series, hour, format, onHour) {
  const max = Math.max(...series.map((s) => s.peak)), step = niceStep(max);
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
  const lines = series.map(({ color, values }) => `<polyline points="${values.map((n, h) => `${x(h)},${y(n)}`).join(' ')}" style="stroke: ${color}" />`).join('');
  const dots = (className, h) => series.map(({ color, values }) => {
    const dot = at(className, x(h), y(values[h]));
    dot.style.setProperty('--color', color);
    return dot;
  });
  plot.insertAdjacentHTML('beforeend', `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${lines}</svg>`);
  plot.append(at('now', x(hour)), ...dots('dot', hour));

  // Hovering reads out the nearest hour, in the heading's row; clicking goes to it
  const hourAt = (e) => {
    const r = plot.getBoundingClientRect();
    return Math.max(0, Math.min(23, Math.round(((e.clientX - r.left) / r.width) * 23)));
  };
  plot.addEventListener('click', (e) => onHour(hourAt(e)));
  const readout = el('span', 'readout'), cursor = at('cursor'), hover = dots('dot hover', hour);
  const hide = (on) => { for (const e of [cursor, ...hover]) e.hidden = on; };
  hide(true);
  plot.append(cursor, ...hover);
  plot.addEventListener('pointermove', (e) => {
    const h = hourAt(e);
    cursor.style.left = `${x(h)}%`;
    hover.forEach((dot, k) => {
      dot.style.left = `${x(h)}%`;
      dot.style.top = `${y(series[k].values[h])}%`;
    });
    hide(h === hour);              // the hour showing has its own marks
    readout.replaceChildren(hourText(h), ...series.map(({ color, values }) => {
      const n = el('b', '', format(values[h]));
      n.style.color = color;
      return n;
    }));
  });
  plot.addEventListener('pointerleave', () => {
    hide(true);
    readout.replaceChildren();
  });

  return el('section', 'day', el('header', '', el('h3', '', STRINGS.station.byHour), readout), plot);
}
