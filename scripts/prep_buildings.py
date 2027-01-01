"""Building footprints -> public/data/buildings/: three levels of detail in tiles, and index.json.

  0  every building, in 2 km tiles
  1  neighbours of similar height merged, small sheds dropped, outlines simplified, 4 km tiles
  2  city blocks as a few masses with the towers kept apart, 8 km tiles
Tiles nest, so the app swaps a tile for its four finer ones as the camera comes closer. Inside a
tile, buildings are sorted tallest first: drawing only the first part leaves out the low ones.

Tile file (gzip), little-endian:
  Uint32    buildings, rings, vertices
  Uint16    height per building, 0.1 m       Int16   ground per building, 0.1 m
  Uint8     rings per building (padded to 2 bytes)
  Uint16    vertices per ring (not closed)
  Int16     x then z per vertex, in the level's unit from the tile's centre, each as the
            difference from the vertex before

Run read_buildings.py and prep_terrain.py first, then with ArcGIS Pro's Python (needs shapely):
python -u scripts/prep_buildings.py
"""
import gzip
import json
import shutil
import time
from multiprocessing import Pool

import numpy as np
import shapely

from common import CACHE, OUT
from prep_terrain import ground_at

DIR = OUT / "buildings"
TILE = (2000, 4000, 8000)          # m
UNIT = (0.1, 0.2, 0.4)             # m, of the coordinates
MIN_HEIGHT = 2.0                   # m; lower ones are ruins, decks and sites without a height
WORKERS = 12
# Level 0
DETAIL, MIN_AREA = 0.5, 12         # m an outline may move, m2
# Levels 1 and 2: gap closed between neighbours (m), outline tolerance (m), smallest part (m2),
# and the ratio between the height classes within which they merge
MERGE = {1: (3.5, 2.0, 130, 1.35), 2: (11, 6.0, 900, 1.7)}
TOWER, TOWER_MERGE = 50, (1.0, 3.0, 150, 1.3)     # m; taller ones merge less in level 2


def tidy(g, tolerance, min_area):
    """Simplified polygons at least min_area big, without holes smaller than that; and which input each came from"""
    g = shapely.simplify(g, tolerance)
    bad = ~shapely.is_valid(g)
    g[bad] = shapely.buffer(g[bad], 0)
    parts, src = shapely.get_parts(g, return_index=True)
    keep = (shapely.area(parts) >= min_area) & (shapely.get_type_id(parts) == 3)
    parts, src = parts[keep], src[keep]
    for i in np.flatnonzero(shapely.get_num_interior_rings(parts)):
        rings = [r for r in parts[i].interiors if shapely.Polygon(r).area >= min_area]
        parts[i] = shapely.Polygon(parts[i].exterior, rings)
    return parts, src


def merge(g, h, gap, tolerance, min_area, ratio):
    """Close the gaps between buildings of about the same height. Keeps their average height by area."""
    out, heights = [], []
    band = np.floor(np.log(h) / np.log(ratio)).astype(int)
    area = shapely.area(g)
    for k in np.unique(band):
        at = band == k
        grown = shapely.union_all(shapely.buffer(g[at], gap / 2, join_style="mitre", quad_segs=1))
        blobs = shapely.get_parts(grown)
        inner = shapely.point_on_surface(g[at])
        who, blob = shapely.STRtree(blobs).query(inner, predicate="within")
        weight = np.bincount(blob, area[at][who], len(blobs))
        mean = np.bincount(blob, (area[at] * h[at])[who], len(blobs)) / np.maximum(weight, 1e-9)
        # Shrink a little further than it grew, for the area the closed gaps added
        parts, src = tidy(shapely.buffer(blobs, -gap / 2, join_style="mitre", quad_segs=1), tolerance, min_area)
        keep = weight[src] > 0
        out.append(parts[keep])
        heights.append(mean[src][keep])
    return np.concatenate(out), np.concatenate(heights)


def write(level, ix, iz, g, h):
    """One tile's file; returns its entry for index.json"""
    if not len(g):
        return None
    size, unit = TILE[level], UNIT[level]
    order = np.argsort(-h, kind="stable")
    g, h = shapely.orient_polygons(g[order]), h[order]
    centre = np.array([(ix + 0.5) * size, (iz + 0.5) * size])
    mid = shapely.get_coordinates(shapely.point_on_surface(g))
    ground = ground_at(mid[:, 0], mid[:, 1])
    rings, owner = shapely.get_rings(g, return_index=True)
    xy, ring = shapely.get_coordinates(rings, return_index=True)
    last = np.r_[ring[1:] != ring[:-1], True]
    xy, ring = np.round((xy[~last] - centre) / unit).astype(int), ring[~last]
    delta = np.diff(xy, axis=0, prepend=[[0, 0]])
    assert abs(delta).max() < 32768 and abs(xy).max() < 65536, f"{level}/{ix}_{iz} doesn't fit"
    counts = np.bincount(owner, minlength=len(g))
    assert counts.max() < 256
    pad = b"\0" * (len(g) % 2)
    data = b"".join([
        np.array([len(g), len(rings), len(xy)], "<u4").tobytes(),
        np.round(h * 10).astype("<u2").tobytes(), np.round(ground * 10).astype("<i2").tobytes(),
        counts.astype("u1").tobytes() + pad, np.bincount(ring, minlength=len(rings)).astype("<u2").tobytes(),
        delta[:, 0].astype("<i2").tobytes(), delta[:, 1].astype("<i2").tobytes()])
    packed = gzip.compress(data, 9, mtime=0)
    (DIR / str(level) / f"{ix}_{iz}.bin").write_bytes(packed)
    low, high = xy.min(0) * unit + centre, xy.max(0) * unit + centre
    return [level, ix, iz, len(g), len(xy), round(float((h + ground).max())), *[round(float(v)) for v in (*low, *high)], len(packed)]


def start_worker():
    global B
    B = np.load(CACHE / "footprints.npz", allow_pickle=True)
    B = {k: B[k] for k in B.files}


def build(job):
    """All of one tile of level 1 or 2 (and with level 1, its four tiles of level 0)"""
    level, ix, iz = job
    size = TILE[level]
    at = (np.floor(B["cx"] / size) == ix) & (np.floor(B["cz"] / size) == iz)
    g, h, cx, cz = shapely.from_wkb(B["wkb"][at]), B["h"][at], B["cx"][at], B["cz"][at]
    done = []
    if level == 1:
        for sz in (2 * iz, 2 * iz + 1):
            for sx in (2 * ix, 2 * ix + 1):
                sub = (np.floor(cx / TILE[0]) == sx) & (np.floor(cz / TILE[0]) == sz)
                if sub.any():
                    parts, src = tidy(g[sub], DETAIL, MIN_AREA)
                    done.append(write(0, sx, sz, parts, h[sub][src]))
        done.append(write(1, ix, iz, *merge(g, h, *MERGE[1])))
    else:
        tower = h >= TOWER
        groups = [merge(g[m], h[m], *how) for m, how in ((tower, TOWER_MERGE), (~tower, MERGE[2])) if m.any()]
        done.append(write(2, ix, iz, *(np.concatenate(p) for p in zip(*groups))))
    return [d for d in done if d]


def footprints():
    """read_buildings.py's polygons, valid and with a height -> footprints.npz, unless it is there already"""
    src, out = CACHE / "buildings.npz", CACHE / "footprints.npz"
    if out.exists() and out.stat().st_mtime > src.stat().st_mtime:
        return
    b = np.load(src)
    rings = shapely.linearrings(b["xy"], indices=np.repeat(np.arange(len(b["rings"])), b["rings"]))
    owner = np.repeat(np.arange(len(b["counts"])), b["counts"])
    first = np.r_[True, owner[1:] != owner[:-1]]
    g = shapely.polygons(rings[first])
    for i in np.flatnonzero(b["counts"] > 1):
        mine = rings[owner == i]
        g[i] = shapely.Polygon(mine[0], mine[1:])
    h = b["roof"]
    bad = ~shapely.is_valid(g)
    g[bad] = shapely.buffer(g[bad], 0)
    keep = h >= MIN_HEIGHT
    g, h = g[keep], h[keep]
    c = shapely.get_coordinates(shapely.centroid(g))
    np.savez(out, wkb=np.array(shapely.to_wkb(g), dtype=object), h=h, cx=c[:, 0], cz=c[:, 1])
    print(f"{len(g)} buildings, {(~keep).sum()} without a height left out", flush=True)


if __name__ == "__main__":
    start = time.time()
    say = lambda text: print(f"{time.time() - start:4.0f} s  {text}", flush=True)
    footprints()
    b = np.load(CACHE / "footprints.npz")
    c = np.column_stack([b["cx"], b["cz"]])
    jobs = [(level, *t) for level in (1, 2) for t in np.unique(np.floor(c / TILE[level]).astype(int), axis=0).tolist()]
    load = {j: ((np.floor(c[:, 0] / TILE[j[0]]) == j[1]) & (np.floor(c[:, 1] / TILE[j[0]]) == j[2])).sum() for j in jobs}
    jobs.sort(key=lambda j: -load[j])             # the longest first, so none is left alone at the end
    if DIR.exists():
        shutil.rmtree(DIR)
    for level in range(3):
        (DIR / str(level)).mkdir(parents=True)
    tiles = []
    with Pool(WORKERS, start_worker) as pool:
        for i, done in enumerate(pool.imap_unordered(build, jobs), 1):
            tiles += done
            if i % 20 == 0 or i == len(jobs):
                say(f"{i}/{len(jobs)} tiles")
    tiles.sort()
    (DIR / "index.json").write_text(json.dumps({"tile": TILE, "unit": UNIT, "tiles": tiles}, separators=(",", ":")))
    for level in range(3):
        mine = [t for t in tiles if t[0] == level]
        say(f"level {level}: {len(mine)} tiles, {sum(t[3] for t in mine)} buildings, {sum(t[4] for t in mine)} vertices, "
            f"{sum(t[-1] for t in mine) / 1e6:.1f} MB, largest {max(t[-1] for t in mine) / 1e3:.0f} kB")
