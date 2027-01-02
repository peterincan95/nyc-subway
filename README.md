# NYC subway flows

A 3D map of trips between New York City subway stations, hour by hour (three.js, Vite).

- **Connections**: an arc per pair of stations, with fireflies travelling along it in both directions. Each firefly stands for `CONFIG.fireflies.ridersPerDot` riders.
  Colour is the borough of destination; an arc mixes its two directions' colours by their riders.
- **Stations**: departures and arrivals in the hour at each station. Looking straight down, two concentric circles; as the camera tilts they shrink away and two columns rise.

With no station selected, the panel shows the network's riders for the hour, a graph of them through the day (one line in both views, as every trip has a departure and an arrival) and the busiest stations, with a button to list them all. Clicking its title row collapses the panel to that row, which stays at the top as the rest scrolls. The boroughs in the legend switch the trips to each on and off.

Hovering a station names it. Clicking one shows only its connections (in the stations view, it dims the other stations) and opens a panel with its riders, a graph of them through the day (departures and arrivals apart in the stations view; click an hour to go to it), top destinations and top origins for the hour. The map moves to it without zooming, and its graph keeps one scale all week. Its back arrow, clicking empty map or Esc clears it.

Zoomed right in, the stations near the middle of the screen are named on the map.

Left-drag pans, scrolling zooms (and tilts), right-drag orbits once tilted. The arrows by the day and hour step them, as do the left and right arrow keys for the hour. Past midnight is the next day, and the last day runs on to the first.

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
| MTA Subway Origin-Destination Ridership Estimate (CSV, `SubwayTraffic1Week.csv`), MTA Subway Stations (GeoJSON) | `data/` |
| MTA subway routes (`routes.geojson`) | `data/` |
| NYC Building Footprints (`NYCBuildings.geojson`) | `data/` |
| USGS 3DEP elevation | `data/dem/`, downloaded by `fetch_dem.py` |
| OSM rivers | `data/osm_water.json`, downloaded by `fetch_rivers.py` |
| OSM parks, cemeteries, golf courses, nature reserves | `data/osm_green.json`, downloaded by `fetch_greenspace.py` |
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

```powershell
& "C:/Program Files/ArcGIS/Pro/bin/Python/envs/arcgispro-py3/python.exe" -u scripts/prep_routes.py
```

```powershell
python -u scripts/fetch_greenspace.py
```

```powershell
& "C:/Program Files/ArcGIS/Pro/bin/Python/envs/arcgispro-py3/python.exe" -u scripts/prep_greenspace.py
```

`prep_terrain.py` also writes the stations' heights into `stations.json`. After running `prep_ridership.py` again, run it with `--stations` for only that.

`prep_ridership.py` reads `SubwayTraffic*.csv` in `data/` (or without one, every `MTA_Subway_Origin-Destination*.csv`) and writes each day of the week it finds, one file per hour. The app starts on `CONFIG.startDay`, and the day arrows step through the rest. The rows are dated 7 to 13 September 2026 (Monday is Labor Day), but the riders are the source's "Estimated Average Ridership".

Each trip has one hour in the source, so departures and arrivals both use that hour. The Staten Island Railway has next to no ridership in the source and is left out.

## Publish

The live site is https://peterincan95.github.io/nyc-subway/. Work happens on `dev`; merging into `main` deploys it to GitHub Pages (`.github/workflows/deploy-pages.yml`).

The live site loads `public/data` from Cloudflare R2: bucket `nyc-subway-data`, at https://nyc-subway-data.peteratwoodmaps.com/2027-01/, set as `VITE_DATA_URL` in the workflow. Its CORS rules allow the Pages site and the dev server. After changing the data:

1. Upload it to a new version folder (needs a one-time `npx wrangler login`): `node scripts/upload_data.mjs nyc-subway-data <version>`. If stopped, it carries on where it left off.
2. Compare every file with the local copy: the same command with `--check`.
3. Point `VITE_DATA_URL` at the new folder.

## How it draws

- `src/staticPass.js`: basemap, arcs and columns are drawn into a texture only when something changes. Other frames reuse it and draw only the fireflies, so basemap detail costs nothing while the camera is still.
- `src/arcs.js`: each frame draws a random part of the arcs (`CONFIG.arcBudget`, adjusting to the computer), brightened so the total light is right. Once the view is still, `CONFIG.smoothFrames` frames are averaged into the full picture with smooth edges.
- `src/fireflies.js`, `src/columns.js`, `src/stationCircles.js`: moved and sized in shaders; the CPU does nothing per firefly per frame.
- `src/lighting.js`: one sun lamp and sky light (`CONFIG.light`), used by the ground, water, buildings and station columns (`CONFIG.stations.light`). Streets are also darkened by how much sky they see between the buildings, worked out in `prep_ground.py`.
- `src/shadows.js`: the buildings' and station columns' shadows, from two depth maps seen from the sun (near and far), redrawn only when the view changes. `CONFIG.light.shadows` switches them off. Buildings that haven't risen cast none; there the sky shading dims the sun instead. The terrain casts none either.
- `src/basemap.js`: terrain, parks, water, shoreline and subway routes. Parks are the land drawn again where `ground_green.png` says so (distance to a park's edge, so edges stay sharp); routes are one line however many services share the track. The terrain mesh only has the shape; slope and sky shading come from maps (`src/groundMaps.js`).
- `src/buildings.js`: 1.08 million buildings in tiles of three levels of detail, loaded as needed: every building; neighbours of similar height merged; blocks as a few masses with towers kept apart. A building rises out of the ground once it is `riseStart` px tall. Below that the ground's maps show it, averaged to the pixel, so the city keeps its texture from afar without flickering.
- `src/stationLabels.js`: station names (`CONFIG.labels.stations`) on a 2D canvas over the map, busiest first where they would overlap. They fade by zoom and by distance from the screen's centre.
- `src/ground.js`: turns the selected station's ring (HTML) and marker (`src/stops.js`) to lie on the ground, when `CONFIG.stops.flatSelected` is on (off by default).
- `src/depthOfField.js`: tilt-shift blur of the still layers, by distance from the screen's centre (`CONFIG.dof`). Fireflies blur themselves to match.
- `src/lens.js`: chromatic aberration and vignette over the finished picture (`CONFIG.lens`).
- New basemap layers go in `src/basemap.js`, as groups in the same scene. Solid ones should write depth, so arcs and fireflies pass behind them, and take their light from `lighting.js`.
