"""Elevation and land -> public/data/land.bin, and each station's height into stations.json.

The land is one adaptive mesh (right-triangulated irregular network): small triangles on slopes,
large ones on flat ground, without cracks. It is cut along the shoreline, where it meets the water
at height 0. Run prep_basemap.py and fetch_dem.py first, and this again after prep_ridership.py.

land.bin    Uint32 vertex count, Uint32 index count, Float32 x,z,height per vertex, Uint32 indices

Run with ArcGIS Pro's Python (needs GDAL and shapely): python -u scripts/prep_terrain.py
With --stations it only writes the stations' heights, from the mesh last built.
"""
import json
import sys
import time
from multiprocessing import Pool

import numpy as np
import shapely
from scipy.ndimage import gaussian_filter

from common import CACHE, OUT
from dem import load

CITY = (-31000, -28000, 26000, 30000)     # x, z: west, north, east, south
SMOOTH = 1.5                              # cells; the maps of prep_ground.py keep the fine detail
ERROR, REGION_ERROR = 3.0, 20.0           # m the mesh may be off, in the city and far from it
FAR = 30_000                              # m from the city at which REGION_ERROR applies
BLOCK = 256                               # cells; no triangle crosses a block's edge, so blocks can be cut alone
WORKERS = 12


def refine(h, limit):
    """Which grid points the mesh needs (size 2^k + 1): those with an error over the limit, and all they depend on"""
    n = h.shape[0] - 1
    err = np.zeros_like(h)
    s = 1
    while s < n:
        # Midpoints of edges along the axes, 2s long
        for axis in (0, 1):
            e, z = (err, h) if axis == 0 else (err.T, h.T)
            lim = limit if axis == 0 else limit.T
            own = abs(z[s::2 * s, ::2 * s] - (z[:-1:2 * s, ::2 * s] + z[2 * s::2 * s, ::2 * s]) / 2) / lim[s::2 * s, ::2 * s]
            if s > 1:
                q = s // 2
                c = e[q::s, q::s]             # centres of the cells one level finer
                c = np.maximum(c[::2], c[1::2])
                pad = np.zeros((c.shape[0], 1), c.dtype)
                left, right = np.hstack([pad, c[:, 1::2]]), np.hstack([c[:, ::2], pad])
                own = np.maximum(own, np.maximum(left, right))
            if 2 * s > BLOCK:
                own[:] = 9
            e[s::2 * s, ::2 * s] = own
        # Centres of cells 2s wide: their long edge is the diagonal through the parent cell's centre
        a, b, c, d = h[:-1:2 * s, :-1:2 * s], h[:-1:2 * s, 2 * s::2 * s], h[2 * s::2 * s, :-1:2 * s], h[2 * s::2 * s, 2 * s::2 * s]
        i, j = np.indices(a.shape)
        middle = np.where((i + j) % 2 == 0, (a + d) / 2, (b + c) / 2)
        own = abs(h[s::2 * s, s::2 * s] - middle) / limit[s::2 * s, s::2 * s]
        for near in (err[:-1:2 * s, s::2 * s], err[2 * s::2 * s, s::2 * s], err[s::2 * s, :-1:2 * s], err[s::2 * s, 2 * s::2 * s]):
            own = np.maximum(own, near)
        if 2 * s > BLOCK:
            own[:] = 9
        err[s::2 * s, s::2 * s] = own
        s *= 2
    return err > 1


def triangles(active):
    """Corners (row, col) x 3 of the mesh's triangles"""
    n = active.shape[0] - 1
    t = np.array([[[0, 0], [n, n], [n, 0]], [[n, n], [0, 0], [0, n]]])    # long edge first, then the right angle
    done = []
    while len(t):
        m = (t[:, 0] + t[:, 1]) // 2
        small = abs(t[:, 0] - t[:, 1]).max(1) < 2
        split = ~small & active[m[:, 0], m[:, 1]]
        done.append(t[~split])
        t, m = t[split], m[split]
        t = np.concatenate([np.stack([t[:, 2], t[:, 0], m], 1), np.stack([t[:, 1], t[:, 2], m], 1)])
    return np.concatenate(done)


def flatten(h, active):
    """The height of the mesh itself at every grid point: those it leaves out lie on its long edges"""
    h = h.copy()
    s = (h.shape[0] - 1) // 2
    while s:
        a, b, c, d = h[:-1:2 * s, :-1:2 * s], h[:-1:2 * s, 2 * s::2 * s], h[2 * s::2 * s, :-1:2 * s], h[2 * s::2 * s, 2 * s::2 * s]
        i, j = np.indices(a.shape)
        mid = h[s::2 * s, s::2 * s]
        mid[:] = np.where(active[s::2 * s, s::2 * s], mid, np.where((i + j) % 2 == 0, (a + d) / 2, (b + c) / 2))
        for z, on in ((h, active), (h.T, active.T)):
            mid = z[s::2 * s, ::2 * s]
            mid[:] = np.where(on[s::2 * s, ::2 * s], mid, (z[:-1:2 * s, ::2 * s] + z[2 * s::2 * s, ::2 * s]) / 2)
        s //= 2
    return h


def ground_at(x, z):
    """Height of the drawn ground at world points, as prep_terrain.py last built it"""
    m = np.load(CACHE / "surface.npz")
    h, cell = m["h"], float(m["cell"])
    c, r = np.clip((x - m["x0"]) / cell, 0, h.shape[1] - 1.001), np.clip((z - m["z0"]) / cell, 0, h.shape[0] - 1.001)
    i, j = r.astype(int), c.astype(int)
    u, v = c - j, r - i
    return (h[i, j] * (1 - u) + h[i, j + 1] * u) * (1 - v) + (h[i + 1, j] * (1 - u) + h[i + 1, j + 1] * u) * v


def station_heights():
    path = OUT / "stations.json"
    meta = json.loads(path.read_text(encoding="utf8"))
    y = ground_at(np.array([s["x"] for s in meta["stations"]]), np.array([s["z"] for s in meta["stations"]]))
    for s, v in zip(meta["stations"], y):
        s["y"] = round(float(v), 1)
    path.write_text(json.dumps(meta, separators=(",", ":"), ensure_ascii=False), encoding="utf8")
    print(f"station heights {y.min():.0f} to {y.max():.0f} m")


def cut(job):
    """One block's triangles (x, z, height) kept to the land; points on the shoreline drop to 0"""
    tri, wkb = job
    land = shapely.from_wkb(wkb)
    if land.is_empty:
        return np.zeros((0, 3, 3))
    shapely.prepare(land)
    shape = shapely.polygons(tri[:, :, :2])
    inside = shapely.contains_properly(land, shape)
    edge = ~inside & shapely.intersects(land, shape)
    out = [tri[inside]]
    shore = shapely.boundary(land)
    shapely.prepare(shore)
    for t, part in zip(tri[edge], shapely.intersection(shape[edge], land)):
        polys = [p for p in shapely.get_parts(part) if p.geom_type == "Polygon" and p.area > 0.5]
        if not polys:
            continue
        pieces = shapely.get_parts(shapely.constrained_delaunay_triangles(shapely.MultiPolygon(polys)))
        c = shapely.get_coordinates(pieces).reshape(-1, 4, 2)[:, :3]
        m = np.linalg.solve(np.column_stack([t[:, :2] - t[2, :2], np.ones(3)]), t[:, 2])
        y = (c - t[2, :2]) @ m[:2] + m[2]
        y = np.where(shapely.dwithin(shore, shapely.points(c), 0.01), 0, y)
        out.append(np.dstack([c, np.maximum(y, 0)]))
    return np.concatenate(out)


if __name__ == "__main__":
    if "--stations" in sys.argv:
        station_heights()
        sys.exit()
    start = time.time()
    say = lambda text: print(f"{time.time() - start:4.0f} s  {text}", flush=True)
    region = load("region")
    cells, x0, z0, cell = region
    n = cells.shape[0]
    p = np.pad(gaussian_filter(cells, SMOOTH), 1, mode="edge")
    h = (p[:-1, :-1] + p[1:, :-1] + p[:-1, 1:] + p[1:, 1:]) / 4          # cells -> grid points
    at = lambda i: x0 + i * cell
    x, z = at(np.arange(n + 1)), z0 + np.arange(n + 1) * cell
    away = np.hypot(np.maximum(0, np.maximum(CITY[0] - x, x - CITY[2]))[None], np.maximum(0, np.maximum(CITY[1] - z, z - CITY[3]))[:, None])
    limit = (ERROR + (REGION_ERROR - ERROR) * np.clip(away / FAR, 0, 1)).astype(np.float32)
    active = refine(h, limit)
    surface = flatten(h, active)
    np.savez(CACHE / "surface.npz", h=surface, x0=x0, z0=z0, cell=cell)
    t = triangles(active)
    say(f"{len(t)} triangles before cutting")

    world = np.dstack([x[t[:, :, 1]], z[t[:, :, 0]], h[t[:, :, 0], t[:, :, 1]]])
    block = np.minimum(t.min(1) // BLOCK, n // BLOCK - 1)
    assert (t.max(1) <= (block + 1) * BLOCK).all(), "a triangle crosses its block's edge"
    key = block[:, 0] * (n // BLOCK) + block[:, 1]
    order = np.argsort(key, kind="stable")
    world, key = world[order], key[order]
    starts = np.r_[0, np.flatnonzero(np.diff(key)) + 1, len(key)]
    land = shapely.from_wkb(np.load(CACHE / "land.npy", allow_pickle=True))
    tree = shapely.STRtree(land)
    side = BLOCK * cell
    jobs = []
    for a, b in zip(starts, starts[1:]):
        r, c = divmod(int(key[a]), n // BLOCK)
        box = shapely.box(x0 + c * side, z0 + r * side, x0 + (c + 1) * side, z0 + (r + 1) * side)
        # The shore of a block's own copy of the land must not include the block's edge
        near = shapely.clip_by_rect(land[tree.query(box)], *shapely.buffer(box, 500).bounds)
        jobs.append((world[a:b], shapely.to_wkb(shapely.MultiPolygon([g for m in near for g in shapely.get_parts(m) if g.geom_type == "Polygon"]))))
    say(f"{len(jobs)} blocks")
    with Pool(WORKERS) as pool:
        parts = []
        for i, part in enumerate(pool.imap(cut, jobs, chunksize=8), 1):
            parts.append(part)
            if i % 256 == 0:
                say(f"{i}/{len(jobs)} blocks cut")
    corners = np.concatenate(parts)
    verts, idx = np.unique(np.round(corners.reshape(-1, 3), 2), axis=0, return_inverse=True)
    idx = idx.reshape(-1, 3)
    # Seen from above, all the same way round
    e1, e2 = verts[idx[:, 1]] - verts[idx[:, 0]], verts[idx[:, 2]] - verts[idx[:, 0]]
    area = e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]
    idx = np.where(area[:, None] > 0, idx[:, ::-1], idx)[abs(area) > 1e-6]
    want = shapely.intersection(shapely.union_all(land), shapely.box(x0, z0, -x0, -z0)).area
    say(f"land area {abs(area).sum() / 2 / want:.6f} of the polygons'")
    assert abs(abs(area).sum() / 2 / want - 1) < 1e-3, "the mesh doesn't cover the land"
    with open(OUT / "land.bin", "wb") as f:
        np.array([len(verts), idx.size], "<u4").tofile(f)
        verts.astype("<f4").tofile(f)
        idx.astype("<u4").ravel().tofile(f)
    say(f"{len(verts)} vertices, {len(idx)} triangles, {(OUT / 'land.bin').stat().st_size / 1e6:.1f} MB")

    station_heights()
