// All UI text. Read when shown, so the dev editor's edits appear on refresh().
export const STRINGS = {
  // Placeholder: lorem ipsum until the title is written
  pageTitle: 'Lorem ipsum',
  loading: 'Loading…',
  loadError: 'Lorem ipsum dolor sit amet.',   // placeholder: the data couldn't be loaded
  views: {
    label: 'View',
    connections: 'Connections',
    stations: 'Stations',
  },
  hour: {
    label: 'Hour',
    previous: 'Previous hour',
    next: 'Next hour',
    am: '{hour} AM',
    pm: '{hour} PM',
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
    close: 'Close',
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
    stops: 'Station markers',
    buildings: 'Buildings',
    land: 'Land',
    coast: 'Shoreline',
    water: 'Water',
  },
};
