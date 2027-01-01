# NYC subway flows

A 3D map of trips between New York City subway stations, hour by hour (three.js, Vite).

- **Connections**: an arc per pair of stations, with fireflies travelling along it in both directions. Each firefly stands for `CONFIG.fireflies.ridersPerDot` riders.
  Colour is the borough of destination; an arc mixes its two directions' colours by their riders.
- **Stations**: two columns per station, departures and arrivals in the hour.

With no station selected, the panel shows the network's riders and busiest stations for the hour. The boroughs in the legend switch the trips to each on and off.

Hovering a station names it. Clicking one shows only its connections and opens a panel with its riders, top destinations and top origins for the hour; clicking empty map or Esc clears it.

Left-drag pans, scrolling zooms (and tilts), right-drag orbits once tilted. The left and right arrow keys step the hour.

## Run

```powershell
npm install
```

```powershell
npm run dev
```

The dev server is at http://localhost:5202. `npm run build` writes `dist/`.

## Data

`public/data/` is built from sources that stay local:

| Source | Where |
| --- | --- |
| MTA Subway Origin-Destination Ridership Estimate (CSV), MTA Subway Stations (GeoJSON) | `data/` |
| OSM land and water polygons | `../shared-data/osm/` (or `$SHARED_DATA`) |

Python 3 with `pandas numpy pyogrio pyproj shapely>=2.1`:

```powershell
python -u scripts/prep_ridership.py
```

```powershell
python -u scripts/prep_basemap.py
```

`prep_ridership.py` reads every `MTA_Subway_Origin-Destination*.csv` in `data/` and writes each day of the week it finds, one file per hour. The app shows the first day (`DAY` in `src/main.js`); more days need a day picker.

Each trip has one hour in the source, so departures and arrivals both use that hour. The Staten Island Railway has no ridership in the source and is left out.

## How it draws

- `src/staticPass.js`: basemap, arcs and columns are drawn into a texture only when something changes. Other frames reuse it and draw only the fireflies, so basemap detail costs nothing while the camera is still.
- `src/arcs.js`: each frame draws a random part of the arcs (`CONFIG.arcBudget`, adjusting to the computer), brightened so the total light is right. Once the view is still, `CONFIG.smoothFrames` frames are averaged into the full picture with smooth edges.
- `src/fireflies.js`, `src/columns.js`: moved and sized in shaders; the CPU does nothing per firefly per frame.
- New basemap layers go in `src/basemap.js`, as groups in the same scene. Solid ones should write depth, so arcs and fireflies pass behind them.
