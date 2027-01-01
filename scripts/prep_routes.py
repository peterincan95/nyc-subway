"""Subway routes -> public/data/routes.bin: the tracks' course on the ground, each stretch once however
many services share it. The Staten Island Railway is left out, as in the ridership.

routes.bin  Float32 x0,z0,x1,z1,distance along the line,height0,height1, per segment

Run prep_terrain.py first, then with ArcGIS Pro's Python: python -u scripts/prep_routes.py
"""
import json

import numpy as np
import shapely

from common import DATA, OUT, to_world
from prep_terrain import ground_at

LEFT_OUT = {"SIR"}
SAME = 25          # m: services closer than this share one line
STUB = 80          # m: shorter leftovers are dropped
TOLERANCE = 2      # m, simplifying
STEP = 40          # m between heights, so the line follows the ground

features = json.loads((DATA / "routes.geojson").read_text(encoding="utf8"))["features"]
lines = []
for f in features:
    if f["properties"]["service"] in LEFT_OUT:
        continue
    own = []
    for line in f["geometry"]["coordinates"]:
        lon, lat = np.array(line)[:, :2].T
        own.append(shapely.linestrings(np.column_stack(to_world(lon, lat))))
    lines += list(shapely.get_parts(shapely.simplify(shapely.line_merge(shapely.multilinestrings(own)), 1)))
print(f"{len(features)} services, {shapely.length(lines).sum() / 1000:.0f} km in {len(lines)} lines", flush=True)

# Longest first; of each next line, only what isn't along one already there
lines.sort(key=lambda g: -g.length)
kept, zone = [], shapely.Polygon()
for i, line in enumerate(lines, 1):
    there = shapely.MultiLineString(kept)
    new = []
    for g in shapely.get_parts(shapely.line_merge(shapely.difference(line, zone))):
        if g.geom_type != "LineString" or g.is_empty:
            continue
        c = shapely.get_coordinates(g)
        # An end cut off beside another line is joined to it
        joined = 0
        for end in (0, -1):
            p = shapely.Point(c[end])
            if kept and p.distance(there) < SAME * 1.5:
                q = shapely.get_coordinates(shapely.shortest_line(p, there))[1:]
                c = np.concatenate([q, c]) if end == 0 else np.concatenate([c, q])
                joined += 1
        # Short leftovers, unless they bridge a gap between two lines
        if g.length >= STUB or (joined == 2 and g.length > SAME):
            new.append(shapely.linestrings(c))
    if new:
        kept += new
        zone = shapely.union(zone, shapely.buffer(shapely.MultiLineString(new), SAME, quad_segs=3))
    if i % 100 == 0:
        print(f"{i}/{len(lines)} lines", flush=True)

courses = [shapely.get_coordinates(shapely.segmentize(shapely.simplify(line, TOLERANCE), STEP))
           for line in shapely.get_parts(shapely.line_merge(shapely.union_all(kept)))]
every = np.concatenate(courses)
heights = np.split(ground_at(every[:, 0], every[:, 1]), np.cumsum([len(c) for c in courses])[:-1])
segs = []
for c, y in zip(courses, heights):
    d = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(c, axis=0).T))])
    segs.append(np.column_stack([c[:-1], c[1:], d[:-1], y[:-1], y[1:]]))
segs = np.concatenate(segs).astype("<f4")
segs.tofile(OUT / "routes.bin")
print(f"{shapely.length(kept).sum() / 1000:.0f} km in {len(kept)} lines, {len(segs)} segments, {segs.nbytes / 1e3:.0f} kB")
stations = json.loads((OUT / "stations.json").read_text(encoding="utf8"))["stations"]
away = shapely.distance(shapely.points([[s["x"], s["z"]] for s in stations]), shapely.union_all(kept))
print(f"stations are {np.median(away):.0f} m from a line (median), {away.max():.0f} m at most ({stations[int(away.argmax())]['name']}), {(away > 100).sum()} over 100 m")
