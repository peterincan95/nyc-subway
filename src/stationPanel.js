// The selected station's panel: riders in the hour, and its busiest destinations and origins
import { CONFIG } from './config.js';
import { STRINGS } from './strings.js';

const TOP = 5;

const el = (tag, className, ...children) => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  e.append(...children);
  return e;
};
/** A station's name and its routes, which tell apart the stations that share a name */
export const stationLabel = (s) => [el('span', 'name', s.name), el('span', 'routes', s.routes.join(' '))];
const riders = (n) => (n > 0 && n < 1 ? STRINGS.station.underOne : Math.round(n).toLocaleString('en-US'));

/** The busiest stations trips go to, and come from, for station i: [{ i, riders }] each */
export function topConnections(pairs, riderStep, i, n = TOP) {
  const to = [], from = [];
  for (let k = 0; k < pairs.length; k += 4) {
    const a = pairs[k], b = pairs[k + 1];
    if (a !== i && b !== i) continue;
    const other = a === i ? b : a;
    const out = (a === i ? pairs[k + 2] : pairs[k + 3]) * riderStep, back = (a === i ? pairs[k + 3] : pairs[k + 2]) * riderStep;
    if (out > 0) to.push({ i: other, riders: out });
    if (back > 0) from.push({ i: other, riders: back });
  }
  const top = (list) => list.sort((x, y) => y.riders - x.riders).slice(0, n);
  return { destinations: top(to), origins: top(from) };
}

export function createStationPanel({ stations, riderStep, onSelect }) {
  const panel = document.getElementById('station');
  let shown = null;

  function list(title, rows) {
    const items = rows.map(({ i, riders: n }) => {
      const s = stations[i];
      const swatch = el('i');
      swatch.style.background = CONFIG.fireflies.classes.find((c) => c.id === s.borough)?.color ?? '';
      swatch.title = STRINGS.boroughs[s.borough] ?? '';
      const button = el('button', '', swatch, el('span', 'label', ...stationLabel(s)), el('span', 'count', riders(n)));
      button.type = 'button';
      button.addEventListener('click', () => onSelect(i));
      return el('li', '', button);
    });
    return el('section', '', el('h3', '', title), items.length ? el('ol', '', ...items) : el('p', 'none', STRINGS.station.none));
  }

  function render() {
    panel.hidden = !shown;
    if (!shown) return;
    const { i, hourText, totals, pairs } = shown;
    const s = stations[i], T = STRINGS.station;
    const { destinations, origins } = topConnections(pairs, riderStep, i);
    const close = el('button', 'close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', T.close);
    close.addEventListener('click', () => onSelect(-1));
    const stat = (label, n, className = '') => el('div', className, el('dt', '', label), el('dd', '', riders(n)));
    panel.replaceChildren(
      el('header', '', el('h2', '', ...stationLabel(s)), close),
      el('dl', '',
        stat(`${T.riders}, ${hourText}`, totals[i * 2] + totals[i * 2 + 1], 'total'),
        stat(STRINGS.legend.departures, totals[i * 2]),
        stat(STRINGS.legend.arrivals, totals[i * 2 + 1])),
      list(T.destinations, destinations),
      list(T.origins, origins),
    );
  }

  return {
    /** data: { i, hourText, totals, pairs } or null to close */
    show(data) {
      if (data && shown?.i !== data.i) panel.scrollTop = 0;
      shown = data;
      render();
    },
    refresh: render,
  };
}
