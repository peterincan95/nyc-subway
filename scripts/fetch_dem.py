"""USGS 3DEP bare-earth elevation -> data/dem/{region,city}_<row>_<col>.tif, in UTM zone 18N metres.

The USGS image service crops and reprojects, so only what the map shows is downloaded.
  region  172 km square, 21 m cells: the terrain's shape
  city    49 km square over New York, 6 m cells: its shading
Tiles already there are skipped, so a stopped run can be started again.

Run: python -u scripts/fetch_dem.py
"""
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

from common import DATA, DEM_GRIDS as GRIDS, DEM_TILE as TILE, to_utm

URL = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage"


def fetch(name, row, col):
    path = DATA / "dem" / f"{name}_{row}_{col}.tif"
    if path.exists():
        return
    cx, cz, cell, n = GRIDS[name]
    half = TILE * n * cell / 2
    x0, z0 = cx - half + col * TILE * cell, cz - half + row * TILE * cell
    w, top = to_utm(x0, z0)
    e, bottom = to_utm(x0 + TILE * cell, z0 + TILE * cell)
    query = urllib.parse.urlencode({
        "bbox": f"{w},{bottom},{e},{top}", "bboxSR": 32618, "imageSR": 32618, "size": f"{TILE},{TILE}",
        "format": "tiff", "pixelType": "F32", "interpolation": "RSP_BilinearInterpolation", "f": "image",
    })
    for attempt in range(4):
        try:
            with urllib.request.urlopen(f"{URL}?{query}", timeout=180) as r:
                data = r.read()
            if data[:2] not in (b"II", b"MM"):
                raise OSError(f"not a TIFF: {data[:200]!r}")
            part = path.with_suffix(".part")
            part.write_bytes(data)
            part.replace(path)
            return
        except OSError as err:
            if attempt == 3:
                raise
            print(f"  {path.name}: {err}; trying again", flush=True)
            time.sleep(3 * (attempt + 1))


(DATA / "dem").mkdir(parents=True, exist_ok=True)
jobs = [(g, r, c) for g, (_, _, _, n) in GRIDS.items() for r in range(n) for c in range(n)]
start = time.time()
with ThreadPoolExecutor(6) as pool:
    futures = {pool.submit(fetch, *j): j for j in jobs}
    for done, f in enumerate(as_completed(futures), 1):
        f.result()
        left = (time.time() - start) / done * (len(jobs) - done)
        print(f"{done}/{len(jobs)} tiles, about {left:.0f} s left", flush=True)
