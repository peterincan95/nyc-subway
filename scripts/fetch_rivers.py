"""Inland water at sea level from OpenStreetMap (Overpass) -> data/.cache/rivers.npy, for prep_basemap.py:
WKB polygons in world metres. The download is kept in data/osm_water.json; delete it to fetch again.

Run fetch_dem.py first, then with ArcGIS Pro's Python: python -u scripts/fetch_rivers.py
"""
import json
import urllib.parse
import urllib.request

import numpy as np
import shapely

from common import CACHE, DATA, to_world
from dem import load

BOX = "39.85,-75.15,41.55,-72.75"      # as REGION in prep_basemap.py
QUERY = f"""[out:json][timeout:170];
(way[natural=water]({BOX})(if:length()>1000);relation[natural=water]({BOX}););out geom;"""
URL = "https://overpass-api.de/api/interpreter"
SEA_LEVEL = 3                          # m; higher water is a lake, or a river above its falls
MIN_AREA = 5000                        # m2

raw = DATA / "osm_water.json"
if not raw.exists():
    print("downloading", flush=True)
    req = urllib.request.Request(URL, urllib.parse.urlencode({"data": QUERY}).encode(), {"User-Agent": "basemap-prep"})
    with urllib.request.urlopen(req, timeout=180) as r:
        text = r.read()
    assert "remark" not in json.loads(text), json.loads(text)["remark"]
    raw.write_bytes(text)


def line(points):
    p = np.array([(q["lon"], q["lat"]) for q in points if q])
    return shapely.linestrings(np.column_stack(to_world(p[:, 0], p[:, 1]))) if len(p) > 1 else None


def area(lines):
    lines = [l for l in lines if l is not None]
    return shapely.union_all(shapely.get_parts(shapely.polygonize([shapely.union_all(lines)]))) if lines else shapely.Polygon()


water = []
for e in json.loads(raw.read_bytes())["elements"]:
    if e["type"] == "way":
        g = area([line(e["geometry"])])
    else:
        ways = [(m["role"], line(m["geometry"])) for m in e["members"] if m["type"] == "way" and "geometry" in m]
        g = shapely.difference(area([l for role, l in ways if role != "inner"]), area([l for role, l in ways if role == "inner"]))
    water += [p for p in shapely.get_parts(shapely.make_valid(g)) if p.geom_type == "Polygon" and p.area > MIN_AREA]
water = np.array(water)

height, x0, z0, cell = load("region")
rng = np.random.default_rng(0)
low = np.zeros(len(water), bool)
for i, g in enumerate(water):
    a, b, c, d = g.bounds
    p = np.column_stack([rng.uniform(a, c, 4000), rng.uniform(b, d, 4000)])
    p = p[shapely.contains_xy(g, p)]
    if not len(p):
        p = shapely.get_coordinates(shapely.point_on_surface(g))
    col, row = ((p[:, 0] - x0) / cell).astype(int), ((p[:, 1] - z0) / cell).astype(int)
    ok = (col >= 0) & (row >= 0) & (col < height.shape[1]) & (row < height.shape[0])
    low[i] = ok.any() and np.percentile(height[row[ok], col[ok]], 75) < SEA_LEVEL
CACHE.mkdir(parents=True, exist_ok=True)
np.save(CACHE / "rivers.npy", np.array(shapely.to_wkb(water[low])), allow_pickle=True)
print(f"{low.sum()} of {len(water)} water areas are at sea level")
