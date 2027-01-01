"""Elevation and buildings -> the ground's shading maps in public/data/, all one channel, 4096 px
over the square in ground.json (12 m each).

ground_slope_x, ground_slope_z   terrain slope, for the sun: 0.5 + sign * sqrt(|slope| / maxSlope) / 2
ground_sky                       how much of the sky the ground sees between hills and buildings, 0-1
ground_cover                     part of the ground covered by buildings, 0-1
ground_height                    mean height of those buildings: sqrt(height / maxHeight)
region_slope_x, region_slope_z   terrain slope of the whole map, 2048 px

The last two stand in for the buildings where they are too small to draw.

Run with ArcGIS Pro's Python (needs GDAL, numba, scipy): python -u scripts/prep_ground.py
"""
import json
import time
from concurrent.futures import ThreadPoolExecutor

import numba as nb
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

from common import CACHE, OUT
from dem import load

MAX_SLOPE, MAX_HEIGHT = 1.0, 450.0
DIRECTIONS, REACH = 16, 400.0      # m, how far away something can block the sky


@nb.njit(parallel=True, cache=True)
def fill(out, xy, starts, ends, value, cell, bands):
    """Burn polygons (rings together, even-odd) into a grid, keeping the highest value"""
    rows, cols = out.shape
    size = (rows + bands - 1) // bands
    for b in nb.prange(bands):
        r0, r1 = b * size, min(rows, (b + 1) * size)
        cross = np.empty(4096)
        for p in range(len(value)):
            a, e = starts[p], ends[p]
            lo, hi = 1e18, -1e18
            for i in range(a, e):
                if not np.isnan(xy[i, 1]):
                    lo, hi = min(lo, xy[i, 1]), max(hi, xy[i, 1])
            for r in range(max(r0, int(np.ceil(lo / cell - 0.5))), min(r1, int(np.floor(hi / cell - 0.5)) + 1)):
                y, k = (r + 0.5) * cell, 0
                for i in range(a, e - 1):
                    y0, y1 = xy[i, 1], xy[i + 1, 1]
                    if (y0 <= y) != (y1 <= y) and not (np.isnan(y0) or np.isnan(y1)):
                        cross[k] = xy[i, 0] + (y - y0) / (y1 - y0) * (xy[i + 1, 0] - xy[i, 0])
                        k += 1
                c = np.sort(cross[:k])
                for j in range(0, k - 1, 2):
                    for q in range(max(0, int(np.ceil(c[j] / cell - 0.5))), min(cols, int(np.floor(c[j + 1] / cell - 0.5)) + 1)):
                        out[r, q] = max(out[r, q], value[p])


@nb.njit(parallel=True, cache=True, fastmath=True)
def sky_view(top, ground, cell, directions, reach):
    """Cosine-weighted share of the sky seen from the ground at every cell"""
    rows, cols = top.shape
    out = np.empty((rows, cols), np.float32)
    steps = []
    d = 1.0
    while d * cell < reach:
        steps.append(d)
        d = max(d + 1, d * 1.35)
    dist = np.array(steps)
    dr = np.empty((directions, len(dist)), np.int64)
    dc = np.empty((directions, len(dist)), np.int64)
    for k in range(directions):
        a = 2 * np.pi * (k + 0.5) / directions
        for i in range(len(dist)):
            dr[k, i], dc[k, i] = round(np.sin(a) * dist[i]), round(np.cos(a) * dist[i])
    for r in nb.prange(rows):
        for c in range(cols):
            total = 0.0
            for k in range(directions):
                steep = 0.0
                for i in range(len(dist)):
                    y, x = r + dr[k, i], c + dc[k, i]
                    if 0 <= y < rows and 0 <= x < cols:
                        steep = max(steep, (top[y, x] - ground[r, c]) / (dist[i] * cell))
                total += 1 / (1 + steep * steep)
            out[r, c] = total / directions
    return out


def shrink(a, k):
    return a.reshape(a.shape[0] // k, k, a.shape[1] // k, k).mean((1, 3))


def save(name, a, quality=88):
    path = OUT / f"{name}.jpg"
    Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(path, quality=quality)
    print(f"        {name}: {path.stat().st_size / 1e6:.1f} MB", flush=True)


def save_slopes(name, h, cell):
    gz, gx = np.gradient(h, cell)
    for axis, g in (("x", gx), ("z", gz)):
        save(f"{name}_slope_{axis}", 0.5 + np.sign(g) * np.sqrt(np.minimum(abs(g) / MAX_SLOPE, 1)) / 2, 92)


start = time.time()
say = lambda text: print(f"{time.time() - start:4.0f} s  {text}", flush=True)
dem, x0, z0, cell = load("city")
b = np.load(CACHE / "buildings.npz")
say("read")

# One run of points per building, its rings separated by NaN
ring_of = np.repeat(np.arange(len(b["rings"])), b["rings"])
xy = np.insert(b["xy"] - [x0, z0], np.cumsum(b["rings"]), np.nan, axis=0)
ring_ends = np.cumsum(b["rings"] + 1)
last = np.cumsum(b["counts"]) - 1
ends = ring_ends[last]
starts = np.r_[0, ends[:-1]]
fine = np.zeros((dem.shape[0] * 2, dem.shape[1] * 2), np.float32)       # 3 m cells
fill(fine, xy, starts, ends, b["roof"].astype(np.float32), cell / 2, 96)
say(f"buildings drawn, {(fine > 0).mean() * (fine.shape[0] * 3 / 1000) ** 2:.0f} km2")

cover = shrink((fine > 0).astype(np.float32), 2)
tall = shrink(fine, 2)
sky = sky_view(dem + tall, dem, float(cell), DIRECTIONS, REACH)
say("sky view")
# Only the ground's own values count; under buildings, fill in from around them
w = (cover < 0.5).astype(np.float32)
with ThreadPoolExecutor(5) as pool:
    blur = lambda a, s: pool.submit(gaussian_filter, a, s, truncate=3)
    jobs = [blur(sky * w, 0.8), blur(w, 0.8), blur(sky * w, 4), blur(w, 4), blur(dem, 1.5)]
    near, near_w, wide, wide_w, smooth = (j.result() for j in jobs)
ground_sky = (near + 0.05 * wide + 1e-4) / (near_w + 0.05 * wide_w + 1e-4)
say("filled in")
cover4, tall4 = shrink(cover, 2), shrink(tall, 2)
save("ground_sky", shrink(ground_sky, 2))
save("ground_cover", cover4)
save("ground_height", np.sqrt(tall4 / np.maximum(cover4, 1e-3) / MAX_HEIGHT) * (cover4 > 0))
save_slopes("ground", shrink(smooth, 2), cell * 2)
region, rx, rz, rcell = load("region")
save_slopes("region", shrink(region, 4), rcell * 4)
(OUT / "ground.json").write_text(json.dumps({
    "box": [x0, z0, dem.shape[1] * cell], "region": [rx, rz, region.shape[1] * rcell],
    "maxSlope": MAX_SLOPE, "maxHeight": MAX_HEIGHT}))
say("done")
