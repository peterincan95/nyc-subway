// All UI text. Read when shown, so the dev editor's edits appear on refresh().
export const STRINGS = {
  pageTitle: 'NYC Subway Traffic',
  loading: 'Loading…',
  loadError: 'Couldn’t load the map data. Try reloading the page.',
  views: {
    label: 'View',
    connections: 'Connections',
    stations: 'Stations',
  },
  // The time showing reads "MON at 9AM"
  days: {                      // by id in stations.json
    monday: 'MON',
    tuesday: 'TUE',
    wednesday: 'WED',
    thursday: 'THU',
    friday: 'FRI',
    saturday: 'SAT',
    sunday: 'SUN',
  },
  at: 'at',
  hour: {
    am: '{hour}AM',
    pm: '{hour}PM',
  },
  steps: {
    nextDay: 'Next day',
    previousDay: 'Previous day',
    nextHour: 'Next hour',
    previousHour: 'Previous hour',
  },
  boroughs: {
    M: 'Manhattan',
    Bk: 'Brooklyn',
    Q: 'Queens',
    Bx: 'Bronx',
  },
  overview: {
    title: 'All stations',
    stations: 'Top stations',
  },
  station: {
    riders: 'Riders',
    byHour: 'Riders by hour',
    destinations: 'Top destinations',
    origins: 'Top origins',
    none: '–',                  // no trips in the hour
    underOne: '<1',             // an average of less than one rider
    back: 'Back',
  },
  panel: {
    collapse: 'Collapse',
    expand: 'Expand',
  },
  legend: {
    destination: 'Destination',
    departures: 'Departures',
    arrivals: 'Arrivals',
  },
  credit: 'Data: MTA, NYC OTI, USGS, © OpenStreetMap contributors',
  // Layer names, shown in the dev editor
  layers: {
    arcs: 'Arcs',
    fireflies: 'Fireflies',
    stations: 'Station columns',
    stationCircles: 'Station circles',
    stops: 'Station markers',
    buildings: 'Buildings',
    land: 'Land',
    parks: 'Parks',
    routes: 'Subway routes',
    coast: 'Shoreline',
    water: 'Water',
  },
};
