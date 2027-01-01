// Look and behaviour. Distances are metres, screen sizes are CSS px, times are seconds.
// Each layer's look is in its own object (edited in Symbology); the rest is Global settings.
export const CONFIG = {
  // Arcs: one per pair of stations, shared by both directions. Coloured by destination borough
  // (fireflies.classes), the two directions' colours mixed by their riders
  arcs: {
    opacity: 0.01,             // 0–1, of the busiest arcs
    selectedOpacity: 0.08,     // 0–1, while a station is selected and only its arcs show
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
    opacity: 0.66,             // 0–1
    overviewScale: 0.45,       // size when zoomed right out, × size
    perspective: 0.7,          // 0 = same size at every depth, 1 = true perspective
    speed: 450,                // m/s along the arc, the same for every firefly
    ridersPerDot: 10,          // riders each firefly stands for
    endFade: 250,              // m over which they appear and vanish at each end
    // By borough of destination (ids as in stations.json); arcs and the legend use these too
    classes: [
      { id: 'M', color: '#4c8dff' },
      { id: 'Bk', color: '#ff4f86' },
      { id: 'Q', color: '#2fd48a' },
      { id: 'Bx', color: '#ffa530' },
    ],
  },

  // Station markers, in the connections view
  stops: {
    color: '#c9d6e4',
    size: 3,                   // px
    opacity: 0.55,             // 0–1
  },

  // Station columns: departures and arrivals in the hour
  stations: {
    maxHeight: 6000,           // m, the column of the busiest station and hour
    scale: 'linear',           // linear or sqrt
    width: 45,                 // m
    minWidth: 3,               // px, so columns stay visible when zoomed out
    gap: 0.15,                 // space between the two columns, × their width
    opacity: 1,                // 0–1
    sideShade: 0.5,            // brightness of the darkest side, × the top
    classes: [
      { id: 'departures', color: '#ffb454' },
      { id: 'arrivals', color: '#4fc3f7' },
    ],
  },

  // Basemap
  water: { color: '#0a0f16' },
  land: { color: '#1a2029', opacity: 1 },
  coast: { color: '#43505f', opacity: 0.9, width: 1 },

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
  boroughFade: 0.3,            // s for a borough switched on or off in the legend

  // Camera
  tiltMax: 62,                 // degrees off vertical when zoomed in (tilt follows zoom)
  tiltStartDistance: 52000,    // m, the camera starts tilting when closer than this
  tiltFullDistance: 16000,     // m, fully tilted when closer than this
  zoomSpeed: 2.2,              // wheel zoom speed at its fastest (middle of the tilt transition)
  zoomSpeedEnds: 0.45,         // zoom speed at the min / max distances, × zoomSpeed
  zoomMomentum: 0.3,           // s, how long a wheel flick keeps zooming
  touchZoomSpeed: 1,           // pinch zoom: 1 = the map follows the fingers
  touchTwistSpeed: 1,          // two-finger twist: 1 = the map turns as far as the fingers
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
  startHour: 8,                // 0–23
  startView: 'connections',    // connections or stations
  dataPath: './data/',
};
