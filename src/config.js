// Look and behaviour. Distances are metres, screen sizes are CSS px, times are seconds.
// Each layer's look is in its own object (edited in Symbology); the rest is Global settings.
export const CONFIG = {
  // Arcs: one per pair of stations, shared by both directions. Coloured by destination borough
  // (fireflies.classes), the two directions' colours mixed by their riders
  arcs: {
    opacity: 0.01,             // 0–1, of the busiest arcs
    selectedOpacity: 0.05,     // 0–1, while a station is selected and only its arcs show
    width: 1.25,               // px
    fullRiders: 1,             // riders in the hour at which an arc reaches its full opacity
    opacityCurve: 0.75,        // 1 = opacity in proportion to riders, lower = quiet arcs show more
    minRiders: 3,              // arcs with fewer riders in the hour are hidden (not their fireflies); all show for a selected station
    height: 0.26,              // arc height as a fraction of the distance between the stations
    blend: 'additive',         // additive or normal
  },

  // Fireflies: points of light travelling along the arcs
  fireflies: {
    coreColor: '#ffffff',
    coreTint: 0.55,            // how much of its borough's colour the core takes: 0 none, 1 all
    size: 1.5,                 // px, the bright core
    glow: 4.9,                 // glow width, × the core
    glowOpacity: 0.19,         // 0–1
    opacity: 0.75,             // 0–1
    brightness: 1,             // × their light, before opacity: the glow fills out, the core stays at full
    selectedOpacity: 1,        // 0–1, while a station is selected and only its fireflies show
    selectedBrightness: 2,     // likewise
    overviewScale: 0.45,       // size when zoomed right out, × size
    perspective: 0.7,          // 0 = same size at every depth, 1 = true perspective
    speed: 450,                // m/s along the arc, the same for every firefly
    ridersPerDot: 10,          // riders each firefly stands for
    endFade: 250,              // m over which they appear and vanish at each end
    // By borough of destination (ids as in stations.json); arcs and the legend use these too
    classes: [
      { id: 'M', color: '#4d9aff' },
      { id: 'Bk', color: '#ff4f86' },
      { id: 'Q', color: '#2fd48a' },
      { id: 'Bx', color: '#ffa530' },
    ],
  },

  // Station markers, in the connections view
  stops: {
    color: '#ffffff',
    startSize: 2,              // px, zoomed right out (maxZoomDistance)
    endSize: 13.5,             // px, zoomed right in (minZoomDistance)
    opacity: 0.55,             // 0–1
    flatSelected: false,       // true = the selected station's marker and ring lie flat on the ground; false = they face the camera
    symbol: {
      layers: [
        {
          icon: "shape/circle",
          size: 12,
          fill: "#888888",
          stroke: "#ffffff",
          strokeWidth: 2.75,
          classColor: "fill",
          strokeOpacity: 1,
          fillOpacity: 0.46,
        },
      ],
    },
  },

  // Labels (src/stationLabels.js)
  labels: {
    // Station names, when zoomed in. Busiest first: one that would overlap a busier station's is left out
    stations: {
      font: 'Helvetica, Arial, sans-serif',
      fontWeight: 400,         // 100–900
      fontSize: 13,            // px
      color: '#fafafa',
      letterSpacing: 0,        // px
      placement: 'below',      // from the station: right, left, above, below, above-right... or center
      gap: 7,                  // px between the station's marker and its name
      opacity: 1,              // 0–1
      zoomRange: [0, 5.5],     // km, the zoom distances they show between (the closest is minZoomDistance)
      zoomFade: 2,             // km over which they fade in, from the far end of zoomRange
      centerFade: [0.4, 0.85], // where they fade out: 0 the screen's centre, 1 the middle of its edges
      fadeTime: 0.25,          // s for a name to come or go as others make room
      effects: [{ type: "halo", width: 2.5, color: "#000000", opacity: 0.44, blur: 1.5 }],
    },
  },

  // Station circles, looking straight down: departures and arrivals in the hour, concentric.
  // Their colours are the columns' (stations.classes)
  stationCircles: {
    maxSize: 67,               // px across, the circle of the busiest station and hour
    minSize: 2,                // px across, the smallest
    scale: 'sqrt',             // sqrt (area in proportion to riders) or linear (width)
    overviewScale: 0.6,        // size when zoomed right out, × size
    opacity: 0.08,             // 0–1, the fill
    outlineWidth: 0.75,        // px
    outlineOpacity: 0.77,      // 0–1
    blend: 'normal',           // normal or additive
    shrinkStart: 0,            // tilt (0 top-down, 1 fully tilted) at which they start to shrink
    shrinkEnd: 0.35,           // tilt at which they are gone
  },

  // Station columns, once the camera tilts: departures and arrivals in the hour
  stations: {
    maxHeight: 6000,           // m, the column of the busiest station and hour
    scale: 'linear',           // linear or sqrt
    width: 45,                 // m
    minWidth: 3,               // px, so columns stay visible when zoomed out
    gap: 0.15,                 // space between the two columns, × their width
    opacity: 1,                // 0–1
    light: 0.85,               // 0–1, how much the sun, sky and shadows shade them: 0 = their plain colour
    shadow: true,              // cast shadows on the city (light.shadows)
    dimSaturation: 0.3,        // 0 grey to 1 full colour, of the stations not selected, circles too
    dimBrightness: 0.35,       // 0 black to 1 unchanged, likewise
    riseStart: 0.1,            // tilt (0 top-down, 1 fully tilted) at which they start to rise
    riseEnd: 0.7,              // tilt at which they stand at full height
    classes: [
      { id: 'departures', color: '#ffb454' },
      { id: 'arrivals', color: '#4fc3f7' },
    ],
  },

  // Basemap
  water: {
    color: '#070a0e',
    roughness: 0.28,           // 0–1, lower = tighter, brighter sun glint
    glint: 0.95,               // strength of the sun's glint
    sheen: 0.68,               // strength of the sky reflected at flat angles
    symbol: { layers: [{ type: "fill", color: "#888888", opacity: 1, classColor: true }] },
  },
  land: {
    color: '#242424',
    opacity: 1,
    exaggeration: 1,           // × true height, of the terrain
    symbol: { layers: [{ type: "fill", color: "#888888", opacity: 1, classColor: true }] },
  },
  parks: {                     // parks, cemeteries, golf courses, nature reserves
    color: '#26382a',
    opacity: 0.3,
    symbol: { layers: [{ type: "fill", color: "#888888", opacity: 1, classColor: true }] },
  },
  routes: { color: '#9aa3ad', opacity: 0.55, width: 1.25 },  // the subway's lines on the ground; width in px, 0 = none
  coast: { color: '#7b828a', opacity: 1, width: 0.25 },   // the shoreline; width in px, 0 = none

  // Buildings, extruded to their roof height. Too small to see, they turn into shading on the ground
  buildings: {
    color: '#3d3f43',
    heightScale: 1,            // × true height
    riseStart: 1,              // px tall at which a building starts to rise out of the ground
    riseEnd: 4,                // px tall at which it stands at its full height
    farRelief: 0.35,           // how much distant buildings still catch the sun, 0 = flat
    detail: 1,                 // higher = finer buildings further away (slower)
    keepTiles: 120,            // tiles kept loaded
  },

  // Light
  light: {
    sunDirection: 270,         // degrees clockwise from north, where the sun is
    sunHeight: 40,             // degrees above the horizon
    sunColor: '#fff1dc',
    sunIntensity: 1.1,
    skyColor: '#c4d3e0',
    groundColor: '#2a3036',    // light from below, on walls
    skyIntensity: 0.8,
    aoIntensity: 1.35,         // how dark streets get between buildings
    shadows: true,             // buildings cast shadows
    shadowStrength: 1,         // 0–1, how much of the sun they keep out
    shadowSoftness: 7,         // m, blur of their edges
    shadowSize: 2048,          // px, each of the two shadow maps: higher = sharper, slower
  },

  // Tilt-shift depth of field: sharp around the screen's centre. Grows with the camera's tilt
  dof: {
    strength: 3.4,             // blur for the distance from the focus
    maxBlur: 0.012,            // largest blur radius, fraction of the screen's height
    sharpRange: 0.19,          // distance from the focus that stays sharp, fraction of the focus distance
  },

  // The camera's lens, over the whole picture
  lens: {
    chromaticAberration: 0.009,// 0–0.03, share of the screen: how far the colours smear at the corners
    dispersionSteps: 8,        // 3–32, samples along the smear: more is smoother and slower
    vignette: 0.46,            // 0–1, how much the corners darken
    vignetteSoftness: 0.8,     // 0.1–1, how far in from the corners it starts
  },

  // Route bullets, by the routes that share a colour (the MTA's: data.ny.gov/d/3uhz-sej2). Letters go black on light colours
  routeColors: {
    123: '#d82233',
    456: '#009952',
    7: '#9a38a1',
    ACE: '#0062cf',
    BDFM: '#eb6800',
    G: '#799534',
    JZ: '#8e5c33',
    L: '#7c858c',
    NQRW: '#f6bc26',
    S: '#7c858c',
  },

  // Distance haze
  fogAmount: 0.2,              // haze × zoom distance, so it looks the same at every zoom
  edgeFadeStart: 62000,        // m from the city centre where the map starts to fade out
  edgeFadeEnd: 84000,          // m

  // Animation
  hourFade: 0.7,               // s to change from one hour to the next
  viewFade: 0.7,               // s to change between the two views
  selectFade: 0.3,             // s for the other stations to dim when one is selected
  boroughFade: 0.3,            // s for a borough switched on or off in the legend

  // Camera
  tiltMax: 65,                 // degrees off vertical when zoomed in (tilt follows zoom)
  tiltStartDistance: 36000,    // m, the camera starts tilting when closer than this
  tiltFullDistance: 9000,      // m, fully tilted when closer than this
  zoomSpeed: 2.2,              // wheel zoom speed at its fastest (middle of the tilt transition)
  zoomSpeedEnds: 0.45,         // zoom speed at the min / max distances, × zoomSpeed
  zoomMomentum: 0.3,           // s, how long a wheel flick keeps zooming
  orbitSpeed: 0.35,            // right-drag: 1 = a drag as long as the window is high turns the map once round
  touchZoomSpeed: 1,           // pinch zoom: 1 = the map follows the fingers
  touchTwistSpeed: 1,          // two-finger twist: 1 = the map turns as far as the fingers
  moveTime: 0.9,               // s to move to a station when it is selected
  northLockTilt: 0.35,         // below this tilt amount (0–1) rotation is off and the view turns north
  northReorientTime: 1.5,      // s to swing back to north-up
  minZoomDistance: 1500,       // m from the ground at the screen's centre
  maxZoomDistance: 95000,      // m
  startZoomDistance: 56000,    // m
  startTarget: { x: 0, z: 0 }, // m east and south of the map's origin
  panLimit: 40000,             // m from the city centre
  nearPlaneFactor: 0.02,       // near plane = zoom distance × this
  farPlaneFactor: 30,          // far plane = zoom distance × this

  // Rendering
  maxPixelRatio: 2,            // caps the resolution on high-density screens
  arcBudget: 6000,             // arcs drawn per frame to begin with; adjusts to the computer's speed
  arcBudgetMin: 3000,          // never fewer than this
  smoothFrames: 48,            // frames averaged once the camera is still: smooth edges, every arc

  // Opening state
  startDay: 'friday',          // as in strings.js
  startHour: 8,                // 0–23
  startView: 'connections',    // connections or stations
  dataPath: './data/',
};
