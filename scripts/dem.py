"""The elevation tiles of fetch_dem.py as arrays, in metres above sea level. Needs GDAL: Pillow
misreads the tiles' empty (ocean) blocks."""
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from osgeo import gdal

from common import DATA, DEM_GRIDS as GRIDS, DEM_TILE as TILE

gdal.UseExceptions()


def load(name):
    """(heights, x and z of the first cell's corner, cell size). Row 0 is north. Water is 0."""
    cx, cz, cell, n = GRIDS[name]
    out = np.zeros((n * TILE, n * TILE), np.float32)

    def read(rc):
        r, c = rc
        a = gdal.Open(str(DATA / "dem" / f"{name}_{r}_{c}.tif")).ReadAsArray()
        out[r * TILE:(r + 1) * TILE, c * TILE:(c + 1) * TILE] = np.maximum(a, 0)

    with ThreadPoolExecutor(8) as pool:
        list(pool.map(read, [(r, c) for r in range(n) for c in range(n)]))
    assert out.max() < 1000
    half = n * TILE * cell / 2
    return out, cx - half, cz - half, cell

