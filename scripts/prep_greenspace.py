"""Parks, cemeteries, golf courses and nature reserves (fetch_greenspace.py) -> public/data/ground_green.png
and region_green.png: how far each point is inside (over 128) or outside them, to draw sharp edges
from a small image. 4096 px over the city, 2048 px over the region, as ground.json.

Run with ArcGIS Pro's Python (needs GDAL and scipy): python -u scripts/prep_greenspace.py
"""
import json
import time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import shapely
from osgeo import gdal, ogr
from PIL import Image
from scipy.ndimage import distance_transform_edt

from common import DATA, OUT, to_world

gdal.UseExceptions()
ogr.UseExceptions()
REACH = 4                                # px of the image from an edge to fully in or out
MIN_AREA = 1500                          # m2
# Protected areas by class: not historic districts, private clubs, watersheds or whole river valleys
PROTECTED = {None, "1", "1a", "1b", "2", "3", "4", "5", "7", "21"}
NOT_GREEN = ("Pinelands National Reserve", "Scenic and Recreational River", "Wild and Scenic River", "Hunting", "Club")

start = time.time()
say = lambda text: print(f"{time.time() - start:4.0f} s  {text}", flush=True)


def wanted(tags):
    if any(w in tags.get("name", "") for w in NOT_GREEN):
        return False
    return any(k in tags for k in ("leisure", "landuse", "amenity")) or tags.get("protect_class") in PROTECTED


def line(points):
    p = np.array([(q["lon"], q["lat"]) for q in points if q])
    return shapely.linestrings(np.column_stack(to_world(p[:, 0], p[:, 1]))) if len(p) > 1 else None


def area(lines):
    """What closed lines enclose, holes left out"""
    lines = [l for l in lines if l is not None]
    return shapely.union_all(shapely.get_parts(shapely.polygonize([shapely.union_all(lines)]))) if lines else shapely.Polygon()


def draw(shapes, x0, z0, side, px, fine):
    """Burn into px * fine cells a side, then the distance to the edge, averaged to px"""
    n = px * fine
    grid = gdal.GetDriverByName("MEM").Create("", n, n, 1, gdal.GDT_Byte)
    grid.SetGeoTransform((x0, side / n, 0, z0, 0, side / n))
    source = ogr.GetDriverByName("MEM" if gdal.VersionInfo() >= "3110000" else "Memory").CreateDataSource("")
    layer = source.CreateLayer("green", geom_type=ogr.wkbUnknown)
    for g in shapes:
        f = ogr.Feature(layer.GetLayerDefn())
        f.SetGeometry(ogr.CreateGeometryFromWkb(shapely.to_wkb(g)))
        layer.CreateFeature(f)
    gdal.RasterizeLayer(grid, [1], layer, burn_values=[1])
    inside = grid.ReadAsArray() > 0
    # In strips, each with what it can reach on either side
    pad, rows = (REACH + 1) * fine, n // 8

    def strip(r):
        a = inside[max(0, r - pad):r + rows + pad]
        d = distance_transform_edt(a).astype(np.float32) - distance_transform_edt(~a).astype(np.float32)
        d = d - 0.5 * np.sign(d)
        d = np.clip(d[r - max(0, r - pad):][:rows] / fine, -REACH, REACH)
        return d.reshape(rows // fine, fine, px, fine).mean((1, 3))

    with ThreadPoolExecutor(4) as pool:
        d = np.concatenate(list(pool.map(strip, range(0, n, rows))))
    return np.clip(np.round(128 + d / REACH * 127), 0, 255).astype(np.uint8), inside.mean() * (side / 1000) ** 2


shapes, seen = [], set()
elements = [e for e in json.loads((DATA / "osm_green.json").read_text(encoding="utf8"))["elements"] if wanted(e.get("tags", {}))]
for i, e in enumerate(elements, 1):
    if e["type"] == "way":
        g = area([line(e["geometry"])])
    else:
        ways = [(m["role"], line(m["geometry"])) for m in e["members"] if m["type"] == "way" and "geometry" in m]
        g = shapely.difference(area([l for role, l in ways if role != "inner"]), area([l for role, l in ways if role == "inner"]))
    shapes += [p for p in shapely.get_parts(shapely.make_valid(g)) if p.geom_type == "Polygon" and p.area > MIN_AREA]
    if i % 1000 == 0:
        say(f"{i}/{len(elements)} areas read")
say(f"{len(shapes)} polygons")

ground = json.loads((OUT / "ground.json").read_text())
for name, box, px, fine in (("ground", "box", 4096, 2), ("region", "region", 2048, 4)):
    image, km2 = draw(shapes, *ground[box], px, fine)
    path = OUT / f"{name}_green.png"
    Image.fromarray(image).save(path, optimize=True)
    say(f"{name}_green: {km2:.0f} km2 with water, {path.stat().st_size / 1e6:.1f} MB")
