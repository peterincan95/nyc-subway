"""data/NYCBuildings.geojson -> data/.cache/buildings.npz: world coordinates and heights in metres.

The file has one feature per line, so it is read in parallel chunks.

Run: python -u scripts/read_buildings.py
"""
import json
import os
import time
from multiprocessing import Pool

import numpy as np

from common import CACHE, DATA, to_world

SRC = DATA / "NYCBuildings.geojson"
FT = 0.3048


def number(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return np.nan


def read(span):
    """Features of the lines starting in a byte range"""
    start, end = span
    coords, rings, roofs, grounds, codes, counts = [], [], [], [], [], []
    with open(SRC, "rb") as f:
        if start:
            f.seek(start - 1)
            f.readline()
        while f.tell() < end:
            line = f.readline()
            if not line:
                break
            if not line.startswith(b'{"type":"Feature"'):
                continue
            feature = json.loads(line.rstrip().rstrip(b","))
            g, p = feature["geometry"], feature["properties"]
            polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
            for poly in polys:
                counts.append(len(poly))
                for ring in poly:
                    rings.append(len(ring))
                    coords.extend(ring)
                roofs.append(number(p["height_roof"]))
                grounds.append(number(p["ground_elevation"]))
                codes.append(int(number(p["feature_code"]) if p["feature_code"] else 0))
    c = np.array(coords)
    return np.column_stack(to_world(c[:, 0], c[:, 1])), np.array(rings), np.array(counts), np.array(roofs) * FT, np.array(grounds) * FT, np.array(codes)


if __name__ == "__main__":
    size, chunks, t = os.path.getsize(SRC), 48, time.time()
    edges = np.linspace(0, size, chunks + 1).astype(np.int64).tolist()
    parts = []
    with Pool(min(8, os.cpu_count() - 1)) as pool:
        for i, part in enumerate(pool.imap(read, zip(edges, edges[1:])), 1):
            parts.append(part)
            if i % 8 == 0:
                print(f"{i}/{chunks} chunks, {time.time() - t:.0f} s", flush=True)
    xy, rings, counts, roof, ground, code = (np.concatenate(p) for p in zip(*parts))
    CACHE.mkdir(parents=True, exist_ok=True)
    np.savez(CACHE / "buildings.npz", xy=xy, rings=rings, counts=counts, roof=roof, ground=ground, code=code)
    print(f"{len(counts)} polygons, {len(rings)} rings, {len(xy)} vertices in {time.time() - t:.0f} s")
