# NYC subway flows

A 3D map of trips between New York City subway stations, hour by hour (three.js, Vite).

- **Connections**: an arc per pair of stations, with fireflies travelling along it in both directions. Each firefly stands for `CONFIG.fireflies.ridersPerDot` riders.
  Colour is the borough of destination; an arc mixes its two directions' colours by their riders.
- **Stations**: departures and arrivals in the hour at each station. Looking straight down, two concentric circles; as the camera tilts they shrink away and two columns rise.

With no station selected, the panel shows the network's riders and busiest stations for the hour. The boroughs in the legend switch the trips to each on and off.

Hovering a station names it. Clicking one shows only its connections (in the stations view, it dims the other stations) and opens a panel with its riders, a graph of them through the day (departures and arrivals apart in the stations view; click an hour to go to it), top destinations and top origins for the hour; clicking empty map or Esc clears it.

Left-drag pans, scrolling zooms (and tilts), right-drag orbits once tilted. The arrows by the day and hour step them, as do the left and right arrow keys for the hour. Past midnight is the next day, if the data has one.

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
| NYC Building Footprints (`NYCBuildings.geojson`) | `data/` |
| USGS 3DEP elevation | `data/dem/`, downloaded by `fetch_dem.py` |
| OSM rivers | `data/osm_water.json`, downloaded by `fetch_rivers.py` |
| OSM land and water polygons | `../shared-data/osm/` (or `$SHARED_DATA`) |

`$NYC_SUBWAY_DATA` points the scripts at another `data/` folder (from a git worktree, say).

Python 3 with `pandas numpy pyogrio pyproj shapely>=2.1`:

```powershell
python -u scripts/prep_ridership.py
```

```powershell
python -u scripts/fetch_dem.py
```

```powershell
python -u scripts/read_buildings.py
```

With ArcGIS Pro's Python, which has GDAL and numba (the OSM rivers, which OSM's sea polygons leave out):

```powershell
& "C:/Program Files/ArcGIS/Pro/bin/Python/envs/arcgispro-py3/python.exe" -u scripts/fetch_rivers.py
```

```powershell
python -u scripts/prep_basemap.py
```

And the rest with ArcGIS Pro's Python again:

```powershell
& "C:/Program Files/ArcGIS/Pro/bin/Python/envs/arcgispro-py3/python.exe" -u scripts/prep_terrain.py
```

```powershell
& "C:/Program Files/ArcGIS/Pro/bin/Python/envs/arcgispro-py3/python.exe" -u scripts/prep_ground.py
```

```powershell
& "C:/Program Files/ArcGIS/Pro/bin/Python/envs/arcgispro-py3/python.exe" -u scripts/prep_buildings.py
```

`prep_terrain.py` also writes the stations' heights into `stations.json`: run it again after `prep_ridership.py`.

`prep_ridership.py` reads every `MTA_Subway_Origin-Destination*.csv` in `data/` and writes each day of the week it finds, one file per hour. The app starts on the first day, and the day arrows step through the rest.

Each trip has one hour in the source, so departures and arrivals both use that hour. The Staten Island Railway has no ridership in the source and is left out.

## How it draws

- `src/staticPass.js`: basemap, arcs and columns are drawn into a texture only when something changes. Other frames reuse it and draw only the fireflies, so basemap detail costs nothing while the camera is still.
- `src/arcs.js`: each frame draws a random part of the arcs (`CONFIG.arcBudget`, adjusting to the computer), brightened so the total light is right. Once the view is still, `CONFIG.smoothFrames` frames are averaged into the full picture with smooth edges.
- `src/fireflies.js`, `src/columns.js`, `src/stationCircles.js`: moved and sized in shaders; the CPU does nothing per firefly per frame.
- `src/lighting.js`: one sun lamp and sky light (`CONFIG.light`), used by the ground, water and buildings. Streets are also darkened by how much sky they see between the buildings, worked out in `prep_ground.py`.
- `src/shadows.js`: the buildings' shadows, from two depth maps seen from the sun (near and far), redrawn only when the view changes. `CONFIG.light.shadows` switches them off. Buildings that haven't risen cast none; there the sky shading dims the sun instead. The terrain casts none either.
- `src/basemap.js`: terrain, water and shoreline. The terrain mesh only has the shape; slope and sky shading come from maps (`src/groundMaps.js`).
- `src/buildings.js`: 1.08 million buildings in tiles of three levels of detail, loaded as needed: every building; neighbours of similar height merged; blocks as a few masses with towers kept apart. A building rises out of the ground once it is `riseStart` px tall. Below that the ground's maps show it, averaged to the pixel, so the city keeps its texture from afar without flickering.
- `src/depthOfField.js`: tilt-shift blur of the still layers, by distance from the screen's centre (`CONFIG.dof`). Fireflies blur themselves to match.
- New basemap layers go in `src/basemap.js`, as groups in the same scene. Solid ones should write depth, so arcs and fireflies pass behind them, and take their light from `lighting.js`.
