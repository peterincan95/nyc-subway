// Registers the app's settings and layers with the dev editor. Loaded on the dev server only.
import { editor } from 'carto-dev-editor';
import { CONFIG } from './config.js';
import { STRINGS } from './strings.js';

export function registerEditor({ refresh, rig, camera, canvas, columns, circles, labels, state, stats, renderer, shown, redraw, groups, basemap, buildings, counts, showClass }) {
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
    main: ['CONFIG.light', 'CONFIG.dof', 'CONFIG.lens', 'CONFIG.fogAmount', 'CONFIG.hourFade', 'CONFIG.orbitSpeed', 'CONFIG.tiltMax', 'CONFIG.tiltStartDistance', 'CONFIG.tiltFullDistance'],
    fields: {
      'CONFIG.dataPath': false,
      'CONFIG.arcBudget': { min: 1000, max: 60000, step: 500 },
      'CONFIG.arcBudgetMin': { min: 1000, max: 20000, step: 500 },
      'CONFIG.startView': { type: 'select', options: ['connections', 'stations'] },
      'CONFIG.startDay': { type: 'select', options: Object.keys(STRINGS.days) },
      'CONFIG.startHour': { min: 0, max: 23, step: 1 },
      'CONFIG.smoothFrames': { min: 0, max: 128, step: 1 },
      'CONFIG.maxPixelRatio': { min: 0.5, max: 3, step: 0.25 },
      'CONFIG.light.sunDirection': { min: 0, max: 360, step: 1, unit: '°' },
      'CONFIG.light.sunHeight': { min: 0, max: 90, step: 1, unit: '°' },
      'CONFIG.light.sunIntensity': { min: 0, max: 4, step: 0.05 },
      'CONFIG.light.skyIntensity': { min: 0, max: 4, step: 0.05 },
      'CONFIG.light.aoIntensity': { min: 0, max: 4, step: 0.05 },
      'CONFIG.light.shadowStrength': { min: 0, max: 1, step: 0.05 },
      'CONFIG.light.shadowSoftness': { min: 0, max: 30, step: 0.5, unit: 'm' },
      'CONFIG.light.shadowSize': { type: 'select', options: [1024, 2048, 4096] },
      'CONFIG.dof.strength': { min: 0, max: 15, step: 0.1 },
      'CONFIG.dof.maxBlur': { min: 0, max: 0.04, step: 0.001 },
      'CONFIG.dof.sharpRange': { min: 0, max: 1, step: 0.01 },
      'CONFIG.lens.chromaticAberration': { min: 0, max: 0.03, step: 0.0005 },
      'CONFIG.lens.dispersionSteps': { min: 3, max: 32, step: 1 },
      'CONFIG.lens.vignette': { min: 0, max: 1, step: 0.01 },
      'CONFIG.lens.vignetteSoftness': { min: 0.1, max: 1, step: 0.01 },
      'CONFIG.fogAmount': { min: 0, max: 1, step: 0.01 },
      'CONFIG.orbitSpeed': { min: 0.05, max: 3, step: 0.05, unit: '×' },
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
      const r = canvas.getBoundingClientRect();
      if (labels.pick(e.clientX - r.left, e.clientY - r.top)) return { layer: 'stationNames', node: CONFIG.labels.stations };
      if (state.view !== 'stations') return null;
      const at = [e.clientX - r.left, e.clientY - r.top, camera, r.width, r.height];
      const node = columns.pick(...at)?.cls;
      if (node) return { layer: 'stations', node };
      return circles.pick(...at) >= 0 ? { layer: 'stationCircles', node: CONFIG.stationCircles } : null;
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
          brightness: num(0, 5, 0.05, '×'),
          selectedOpacity: opacity,
          selectedBrightness: num(0, 5, 0.05, '×'),
          ridersPerDot: num(1, 50, 1, null, 'Riders per firefly'),
          speed: num(0, 5000, 50, 'm/s'),
          overviewScale: num(0.1, 2, 0.05, '×'),
          perspective: num(0, 1, 0.05),
          endFade: num(0, 1500, 10, 'm'),
        }),
        own: ['symbol', 'coreColor', 'coreTint', 'size', 'glow', 'glowOpacity', 'opacity', 'brightness', 'selectedOpacity', 'selectedBrightness', 'ridersPerDot', 'speed', 'overviewScale', 'perspective', 'endFade'],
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
          light: num(0, 1, 0.05, null, 'Scene light'),
          shadow: { type: 'boolean', label: 'Cast shadows' },
          dimSaturation: num(0, 1, 0.05, null, 'Unselected saturation'),
          dimBrightness: num(0, 1, 0.05, null, 'Unselected brightness'),
          riseStart: num(0, 1, 0.01, 'tilt'),
          riseEnd: num(0, 1, 0.01, 'tilt'),
        }),
        own: ['symbol', 'opacity', 'maxHeight', 'scale', 'width', 'minWidth', 'gap', 'light', 'shadow', 'dimSaturation', 'dimBrightness', 'riseStart', 'riseEnd'],
        children: {
          key: 'classes',
          label: (c) => STRINGS.legend[c.id],
          own: ['symbol', 'color', 'opacity'],
          setVisible: (c, on) => {         // in the circles too
            columns.meshOf(c).visible = on;
            circles.showSide(CONFIG.stations.classes.indexOf(c), on);
            redraw();
          },
        },
      },
      layer('stationCircles', 'point', shownBy('stationCircles'), {
        symbol: symbol('outlineWidth', 'outlineOpacity'),
        maxSize: num(4, 200, 1, 'px'),
        minSize: num(0, 20, 0.5, 'px'),
        scale: { type: 'select', options: ['sqrt', 'linear'] },
        overviewScale: num(0.1, 2, 0.05, '×'),
        opacity,
        outlineWidth: num(0, 6, 0.25, 'px'),
        outlineOpacity: opacity,
        blend: { type: 'select', options: ['normal', 'additive'] },
        shrinkStart: num(0, 1, 0.01, 'tilt'),
        shrinkEnd: num(0, 1, 0.01, 'tilt'),
      }),
    ],
    labels: [
      {
        id: 'stationNames', label: STRINGS.layers.stationNames, node: CONFIG.labels.stations, geometry: 'point', visible: shownBy('labels'),
        props: {
          zoomRange: { type: 'range', min: 0, max: 30, step: 0.1, unit: 'km' },
          zoomFade: num(0, 20, 0.1, 'km'),
          centerFade: { type: 'range', min: 0, max: 1.5, step: 0.01, label: 'Fade from centre' },
          opacity,
          gap: num(0, 30, 0.5, 'px'),
          fadeTime: num(0, 2, 0.05, 's'),
        },
      },
    ],
    basemap: [
      layer('stops', 'point', shownBy('stops'), { symbol: symbol(), color, flatSelected: { type: 'boolean', label: 'Selected lies flat' }, startSize: num(0, 32, 0.5, 'px', 'Start size (zoomed out)'), endSize: num(0, 32, 0.5, 'px', 'End size (zoomed in)'), opacity }),
      layer('routes', 'line', groupBy('routes'), { symbol: symbol('width'), color, opacity, width: num(0, 6, 0.25, 'px') }),
      layer('coast', 'line', groupBy('coast'), { symbol: symbol('width'), color, opacity, width: num(0, 6, 0.25, 'px') }),
      layer('buildings', 'polygon', { get: () => groups.buildings.visible, set: (v) => { groups.buildings.visible = v; basemap.showBuildings(v); redraw(); } }, {
        symbol: symbol(), color,
        heightScale: num(0, 5, 0.1, '×'),
        riseStart: num(0, 20, 0.1, 'px'),
        riseEnd: num(0.1, 40, 0.1, 'px'),
        farRelief: num(0, 2, 0.05),
        detail: num(0.25, 4, 0.05, '×'),
        keepTiles: num(30, 400, 10),
      }),
      layer('land', 'polygon', groupBy('land'), { symbol: symbol(), color, opacity, exaggeration: num(0, 10, 0.1, '×') }),
      layer('parks', 'polygon', groupBy('parks'), { symbol: symbol(), color, opacity }),
      layer('water', 'polygon', groupBy('water'), { symbol: symbol(), color, roughness: num(0.02, 1, 0.01), glint: num(0, 5, 0.05), sheen: num(0, 3, 0.01) }),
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
        'Station names': labels.count,
        Buildings: buildings.stats.shown,
        'Building tiles': `${buildings.stats.tiles} drawn, ${buildings.stats.casting} casting shadows, ${buildings.stats.loaded} loaded`,
        'Still layers redrawn': `${stats.still} of ${stats.frames} frames`,
        'Geometries, textures': `${renderer.info.memory.geometries}, ${renderer.info.memory.textures}`,
      };
    },
  });
}
