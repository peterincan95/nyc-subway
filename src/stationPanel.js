// The panel on the right: the selected station's riders in the hour and its busiest destinations
// and origins, or with none selected the whole network's riders and busiest stations. Both graph the day's riders
import { Color } from 'three';
import { CONFIG } from './config.js';
import { STRINGS } from './strings.js';
import { dayChart } from './dayChart.js';

const TOP = 5, TOP_STATIONS = 20;

const el = (tag, className, ...children) => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  e.append(...children);
  return e;
};
function routeBullet(route) {
  const bullet = el('span', 'route', route);
  const key = Object.keys(CONFIG.routeColors).find((k) => k.includes(route));
  const color = key ? CONFIG.routeColors[key] : '#7c858c';
  const { r, g, b } = new Color(color);      // linear
  bullet.style.background = color;
  bullet.style.color = 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.5 ? '#000' : '#fff';
  return bullet;
}
/** A station's name and its routes, which tell apart the stations that share a name */
export const stationLabel = (s) => [el('span', 'name', s.name), el('span', 'routes', ...s.routes.map(routeBullet))];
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

/** The stations with the most departures and arrivals: [{ i, riders }] */
export function topStations(totals, n = TOP_STATIONS) {
  return Array.from({ length: totals.length / 2 }, (_, i) => ({ i, riders: totals[i * 2] + totals[i * 2 + 1] }))
    .sort((x, y) => y.riders - x.riders).slice(0, n);
}

/** The network's trips in an hour: each has one departure */
function tripsOf(totals) {
  let trips = 0;
  for (let k = 0; k < totals.length; k += 2) trips += totals[k];
  return trips;
}

/** week: every hour's totals, all days */
export function createStationPanel({ stations, week, view, onSelect, onHour }) {
  const panel = document.getElementById('station');
  // The title row stays put while the body scrolls. Both are kept between renders, so the scroll position is too
  const top = el('div'), body = el('div', 'body');
  panel.append(top, body);
  const peakTrips = Math.max(...week.map(tripsOf));
  let shown = null, collapsed = false, allStations = false;

  /** A button with a 16 x 16 line icon; path: its SVG path */
  function iconButton(className, path, label, onClick) {
    const button = el('button', `icon ${className}`);
    button.type = 'button';
    button.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${path}" /></svg>`;
    button.setAttribute('aria-label', label);
    if (onClick) button.addEventListener('click', onClick);
    return button;
  }
  /** The panel's top row: a click anywhere on it but the back arrow collapses or expands the panel
   *  to just this row; back: what a back arrow does, if there is one */
  function header(title, back) {
    const label = () => (collapsed ? STRINGS.panel.expand : STRINGS.panel.collapse);
    const fold = iconButton('fold', 'M3 10.5l5-5 5 5', label());   // its clicks reach the row
    fold.setAttribute('aria-expanded', !collapsed);
    const row = el('header', 'title', ...(back ? [iconButton('back', 'M7.5 3L2.5 8l5 5M2.5 8h11', STRINGS.station.back, back)] : []), title, fold);
    row.addEventListener('click', (e) => {
      if (e.target.closest('.back')) return;
      collapsed = !collapsed;
      panel.classList.toggle('collapsed', collapsed);
      fold.setAttribute('aria-label', label());
      fold.setAttribute('aria-expanded', !collapsed);
    });
    return row;
  }

  function list(title, rows) {
    const items = rows.map(({ i, riders: n }) => {
      const s = stations[i];
      const button = el('button', '', el('span', 'label', ...stationLabel(s)), el('span', 'count', riders(n)));
      button.type = 'button';
      button.addEventListener('click', () => onSelect(i));
      return el('li', '', button);
    });
    return el('section', '', el('h3', '', title), items.length ? el('ol', '', ...items) : el('p', 'none', STRINGS.station.none));
  }

  /** The busiest stations, and until it is clicked a button that lists the whole network's */
  function stationList(totals) {
    const section = list(STRINGS.overview.stations, topStations(totals, allStations ? stations.length : TOP_STATIONS));
    if (allStations) return section;
    const more = el('button', 'more', STRINGS.overview.showAll);
    more.type = 'button';
    more.addEventListener('click', () => {
      allStations = true;
      render();
      body.querySelectorAll('li button')[TOP_STATIONS]?.focus({ preventScroll: true });   // the button is gone; carry on from the first new row
    });
    section.append(more);
    return section;
  }

  const stat = (label, n, className = '', color = '') => {
    const name = el('dt', '', label);
    name.style.color = color;
    return el('div', className, name, el('dd', '', riders(n)));
  };

  function render() {
    panel.hidden = !shown;
    if (!shown) return;
    const { i, hour, day, pairs, riderStep } = shown;
    const totals = day[hour];
    const T = STRINGS.station;
    if (i < 0) {
      const trips = day.map(tripsOf);
      top.replaceChildren(header(el('h2', '', STRINGS.overview.title)));
      body.replaceChildren(
        el('dl', '', stat(T.riders, trips[hour], 'total')),
        dayChart([{ color: 'var(--accent)', values: trips, peak: peakTrips }], hour, riders, onHour),
        stationList(totals),
      );
      return;
    }
    const s = stations[i];
    // The stations view tells departures and arrivals apart, in its own colours; the connections view has their sum
    const split = view === 'stations';
    const colors = split ? ['departures', 'arrivals'].map((id) => CONFIG.stations.classes.find((c) => c.id === id).color) : [];
    const series = (split
      ? colors.map((color, k) => ({ color, of: (t) => t[i * 2 + k] }))
      : [{ color: 'var(--accent)', of: (t) => t[i * 2] + t[i * 2 + 1] }]
    ).map(({ color, of }) => ({ color, values: day.map(of), peak: Math.max(...week.map(of)) }));
    const { destinations, origins } = topConnections(pairs, riderStep, i);
    top.replaceChildren(header(el('h2', '', ...stationLabel(s)), () => onSelect(-1)));
    body.replaceChildren(
      el('dl', '',
        stat(T.riders, totals[i * 2] + totals[i * 2 + 1], 'total'),
        stat(STRINGS.legend.departures, totals[i * 2], '', colors[0]),
        stat(STRINGS.legend.arrivals, totals[i * 2 + 1], '', colors[1])),
      dayChart(series, hour, riders, onHour),
      list(T.destinations, destinations),
      list(T.origins, origins),
    );
  }

  return {
    /** data: { i, hour, day, pairs, riderStep }; i is -1 for the overview, day is each hour's totals */
    show(data) {
      const moved = shown?.i !== data.i;
      shown = data;
      render();
      if (moved) body.scrollTop = 0;
    },
    setView(v) { view = v; render(); },
    refresh: render,
  };
}
