// Station names over the map, on a 2D canvas: only when zoomed in, fading out away from the
// screen's centre. Each name is drawn once into a small canvas and copied from there, which
// keeps its halo cheap and lets name and halo fade as one.
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { drawLabel, inZoomRange, labelStyle, loadLabelFont, placeLabel } from './labels.js';

const COVER_EVERY = 8;     // frames between checks of whether a column covers a name: the fade hides the wait

const ease = (k) => k * k * (3 - 2 * k);
/** 1 up to `from`, 0 past `to` */
const fadeOut = (v, from, to) => ease(1 - THREE.MathUtils.clamp((v - from) / Math.max(to - from, 1e-4), 0, 1));

/**
 * weights: each station's riders, so the busiest are named first.
 * radiusOf(i): px, the half size of what is drawn at a station
 * covering(x, y): the station whose column is drawn at a point (px), or -1
 */
export function createStationLabels(canvas, { stations, camera, weights, radiusOf, covering }) {
  const ctx = canvas.getContext('2d');
  const busiest = stations.map((_, i) => i).sort((a, b) => weights[b] - weights[a]);
  const levels = new Float32Array(stations.length);      // 0–1, each name's own fade
  const covered = new Uint8Array(stations.length);
  const sprites = new Map();
  const p = new THREE.Vector3();
  let style, width = 1, height = 1, ratio = 1, blank = true, drawn = [], turn = 0;

  function spriteOf(i) {
    let sprite = sprites.get(i);
    if (sprite) return sprite;
    const text = stations[i].name;
    const reach = (e) => (e.width ?? 0) + (e.blur ?? 0) * 3 + Math.max(Math.abs(e.offsetX ?? 0), Math.abs(e.offsetY ?? 0));
    const pad = Math.ceil(style.fontSize / 2 + Math.max(0, ...style.effects.map(reach)));
    const at = placeLabel(ctx, text, { ...style, placement: 'center' }, 0, 0);
    const w = -at.x * 2, h = style.fontSize;
    const image = Object.assign(document.createElement('canvas'), { width: Math.ceil((w + pad * 2) * ratio), height: Math.ceil((h + pad * 2) * ratio) });
    const c = image.getContext('2d');
    c.scale(ratio, ratio);
    drawLabel(c, text, style, pad, pad + h / 2);
    sprite = { image, pad };
    sprites.set(i, sprite);
    return sprite;
  }
  const away = (i) => camera.position.distanceToSquared(p.set(stations[i].x, stations[i].y ?? 0, stations[i].z));
  /** Whether a nearer station's column is in front of a point */
  function behind(i, x, y) {
    const k = covering(x, y);
    return k >= 0 && k !== i && away(k) < away(i);
  }
  function refresh() {
    style = labelStyle([CONFIG.labels.stations]);
    sprites.clear();
    loadLabelFont(style, refresh);
  }
  refresh();

  return {
    refresh,
    setSize(w, h, pixelRatio) {
      if (w === width && h === height && pixelRatio === ratio) return;
      if (pixelRatio !== ratio) sprites.clear();
      width = w; height = h; ratio = pixelRatio;
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    },
    /** Each frame. distance: m, the zoom; selected: named first; hovered: not named, as its tooltip does that */
    update(dt, { distance, selected, hovered, visible }) {
      const c = CONFIG.labels.stations, km = distance / 1000;
      const zoomed = visible && inZoomRange(style, km) ? c.opacity * fadeOut(km, style.zoomRange[1] - c.zoomFade, style.zoomRange[1]) : 0;
      if (zoomed <= 0) {
        if (!blank) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); }
        blank = true;
        drawn = [];
        levels.fill(0);
        return;
      }
      const step = dt / Math.max(c.fadeTime, 1e-3);
      const taken = [], next = [];
      turn++;
      for (const i of selected >= 0 ? [selected, ...busiest.filter((k) => k !== selected)] : busiest) {
        const s = stations[i];
        p.set(s.x, (s.y ?? 0) * CONFIG.land.exaggeration, s.z).project(camera);
        const centred = p.z > 1 ? 0 : fadeOut(Math.hypot(p.x, p.y), ...c.centerFade);
        if (centred <= 0) { levels[i] = 0; continue; }
        const x = (p.x * 0.5 + 0.5) * width, y = (0.5 - p.y * 0.5) * height;
        const at = placeLabel(ctx, s.name, style, x, y, { radius: radiusOf(i), gap: c.gap });
        const [x0, y0, x1, y1] = at.box;
        if ((turn + i) % COVER_EVERY === 0) covered[i] = behind(i, x, y) || behind(i, (x0 + x1) / 2, (y0 + y1) / 2);
        const free = i !== hovered && !covered[i] && !taken.some((b) => x0 < b[2] && x1 > b[0] && y0 < b[3] && y1 > b[1]);
        if (free) taken.push(at.box);
        levels[i] = THREE.MathUtils.clamp(levels[i] + (free ? step : -step), 0, 1);
        if (levels[i] > 0) next.push({ i, ...at, alpha: zoomed * centred * ease(levels[i]) });
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const { i, x, y, alpha } of next) {
        const { image, pad } = spriteOf(i);
        ctx.globalAlpha = alpha;
        ctx.drawImage(image, Math.round((x - pad) * ratio), Math.round((y - style.fontSize / 2 - pad) * ratio));   // whole pixels keep the text sharp
      }
      ctx.globalAlpha = 1;
      drawn = next;
      blank = false;
    },
    /** Whether a name is drawn at a point (px) */
    pick: (x, y) => drawn.some(({ box: b, alpha }) => alpha > 0.1 && x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]),
    get count() { return drawn.length; },
  };
}
