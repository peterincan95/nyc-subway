// Registers the app's settings and layers with the dev editor. Loaded on the dev server only.
import { editor } from 'carto-dev-editor';
import { CONFIG } from './config.js';
import { STRINGS } from './strings.js';

export function registerEditor({ refresh, rig, camera, canvas, columns, state, stats, renderer, shown, redraw, groups, counts, showClass }) {
  const num = (min, max, step, unit, label) => ({ type: 'number', min, max, step, ...(unit && { unit }), ...(label && { label }) });
  const symbol = (...replaces) => ({ type: 'symbol', replaces });
  const color = { type: 'color' }, opacity = { type: 'opacity' };
  const shownBy = (key) => ({ get: () => shown[key], set: (v) => { shown[key] = v; redraw(); } });
  const groupBy = (key) => ({ get: () => groups[key].visible, set: (v) => { groups[key].visible = v; redraw(); } });
  const layer = (id, geometry, visible, props, extra) => ({
    id, geometry, visible, props, label: STRINGS.layers[id], node: CONFIG[id], own: Object.keys(props), ...extra,
  });

  editor.register('settings', {
    refresh,
    main: ['CONFIG.fogAmount', 'CONFIG.hourFade', 'CONFIG.tiltMax', 'CONFIG.tiltStartDistance', 'CONFIG.tiltFullDistance'],
    fields: {
      'CONFIG.dataPath': false,
      'CONFIG.arcBudget': { min: 1000, max: 60000, step: 500 },
      'CONFIG.arcBudgetMin': { min: 1000, max: 20000, step: 500 },
      'CONFIG.startView': { type: 'select', options: ['connections', 'stations'] },
      'CONFIG.startHour': { min: 0, max: 23, step: 1 },
      'CONFIG.smoothFrames': { min: 0, max: 128, step: 1 },
      'CONFIG.maxPixelRatio': { min: 0.5, max: 3, step: 0.25 },
      'CONFIG.fogAmount': { min: 0, max: 1, step: 0.01 },
      'CONFIG.tiltMax': { min: 0, max: 80, unit: '°' },
      'CONFIG.tiltStartDistance': { min: 5000, max: 95000, step: 500, unit: 'm' },
      'CONFIG.tiltFullDistance': { min: 1000, max: 60000, step: 500, unit: 'm' },
    },
    camera: {
      label: 'Start view',
      get: () => ({
        'CONFIG.startTarget.x': Math.round(rig.controls.target.x),
        'CONFIG.startTarget.z': Math.round(rig.controls.target.z),
        'CONFIG.startZoomDistance': Math.round(rig.distance),
      }),
    },
  });

  editor.register('symbology', {
    refresh,
    pick(e) {
      if (state.view !== 'stations') return null;
      const r = canvas.getBoundingClientRect();
      const node = columns.pick(e.clientX - r.left, e.clientY - r.top, camera, r.width, r.height)?.cls;
      return node && { layer: 'stations', node };
    },
    layers: [
      {
        ...layer('fireflies', 'point', shownBy('fireflies'), {
          symbol: symbol('coreColor', 'coreTint', 'glow', 'glowOpacity'),
          color,
          coreColor: color,
          coreTint: num(0, 1, 0.05),
          size: num(0.5, 12, 0.1, 'px'),
          glow: num(1, 12, 0.1, '×'),
          glowOpacity: opacity,
          opacity,
          ridersPerDot: num(1, 50, 1, null, 'Riders per firefly'),
          speed: num(0, 5000, 50, 'm/s'),
          overviewScale: num(0.1, 2, 0.05, '×'),
          perspective: num(0, 1, 0.05),
          endFade: num(0, 1500, 10, 'm'),
        }),
        own: ['symbol', 'coreColor', 'coreTint', 'size', 'glow', 'glowOpacity', 'opacity', 'ridersPerDot', 'speed', 'overviewScale', 'perspective', 'endFade'],
        children: {
          key: 'classes',
          label: (c) => STRINGS.boroughs[c.id],
          own: ['symbol', 'color'],
          setVisible: showClass,
        },
      },
      layer('arcs', 'line', shownBy('arcs'), {
        symbol: symbol('width'),
        opacity: { ...opacity, max: 0.2, step: 0.001 },   // thousands overlap, so small steps matter
        selectedOpacity: opacity,
        width: num(0.25, 6, 0.25, 'px'),
        fullRiders: num(1, 1000, 1, null, 'Riders at full opacity'),
        opacityCurve: num(0.1, 2, 0.05),
        minRiders: num(0, 100, 0.5),
        height: num(0, 1, 0.01, '×'),
        blend: { type: 'select', options: ['additive', 'normal'] },
      }),
      {
        ...layer('stations', 'polygon', shownBy('stations'), {
          symbol: symbol(),
          color,
          opacity,
          maxHeight: num(500, 20000, 100, 'm'),
          scale: { type: 'select', options: ['linear', 'sqrt'] },
          width: num(20, 500, 5, 'm'),
          minWidth: num(0, 12, 0.5, 'px'),
          gap: num(0, 2, 0.05, '×'),
          sideShade: num(0, 1, 0.05),
        }),
        own: ['symbol', 'opacity', 'maxHeight', 'scale', 'width', 'minWidth', 'gap', 'sideShade'],
        children: {
          key: 'classes',
          label: (c) => STRINGS.legend[c.id],
          own: ['symbol', 'color', 'opacity'],
          setVisible: (c, on) => { columns.meshOf(c).visible = on; redraw(); },
        },
      },
    ],
    basemap: [
      layer('stops', 'point', shownBy('stops'), { symbol: symbol(), color, size: num(0, 16, 0.5, 'px'), opacity }),
      layer('coast', 'line', groupBy('coast'), { symbol: symbol('width'), color, opacity, width: num(0.25, 6, 0.25, 'px') }),
      layer('land', 'polygon', groupBy('land'), { symbol: symbol(), color, opacity }),
      layer('water', 'polygon', groupBy('water'), { symbol: symbol(), color }),
    ],
  });

  editor.register('performance', {
    stats: () => {
      const { arcs, fireflies } = counts();
      return {
        'Render time (CPU)': `${stats.cpu.toFixed(2)} ms`,
        'Draw calls': stats.calls,
        Triangles: stats.triangles,
        Arcs: arcs,
        'Arcs per frame': Math.round(stats.budget()),
        Fireflies: fireflies,
        'Still layers redrawn': `${stats.still} of ${stats.frames} frames`,
        'Geometries, textures': `${renderer.info.memory.geometries}, ${renderer.info.memory.textures}`,
      };
    },
  });
}
