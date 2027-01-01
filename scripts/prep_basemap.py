"""OSM land and water polygons -> public/data/coast.bin, and data/.cache/land.npy for prep_terrain.py.

coast.bin   Float32 x0,z0,x1,z1,distance along the line, per segment
land.npy    the land as WKB polygons, in world metres

OSM's sea ends where a river's mouth does, so the tidal rivers of fetch_rivers.py are cut out of the land.

Run: python -u scripts/prep_basemap.py
"""
import numpy as np
import pyogrio
import shapely

from common import CACHE, OUT, SHARED, to_world

REGION = (-75.15, 39.85, -72.75, 41.55)   # lon/lat: everything the map can show
CITY = (-74.3, 40.48, -73.65, 40.95)      # kept in detail
CITY_TOLERANCE, REGION_TOLERANCE = 3, 30  # m, how far simplifying may move a shoreline
MIN_AREA = 400, 40_000                    # m2, smaller islands and ponds are dropped


def read(kind):
    path = SHARED / "osm" / f"{kind}-polygons-split-4326" / f"{kind}_polygons.shp"
    print(f"reading {kind}", flush=True)
    wkb = pyogrio.raw.read(path, bbox=REGION, columns=[])[2]
    g = shapely.make_valid(shapely.from_wkb(wkb))
    return shapely.intersection(shapely.union_all(g), shapely.box(*REGION))


def project(geom):
    return shapely.transform(geom, lambda c: np.column_stack(to_world(c[:, 0], c[:, 1])))


def polygons(geom, min_area):
    """Polygons at least min_area big, without holes smaller than that"""
    out = []
    for p in shapely.get_parts(geom):
        if p.geom_type == "Polygon" and p.area >= min_area:
            out.append(shapely.Polygon(p.exterior, [r for r in p.interiors if shapely.Polygon(r).area >= min_area]))
    return out


land_ll, water_ll = read("land"), read("water")
box = shapely.box(*REGION)
gap = 1 - (land_ll.area + water_ll.area) / box.area
print(f"land + water cover the region to within {gap:.2e}; overlap {shapely.intersection(land_ll, water_ll).area / box.area:.2e}", flush=True)
assert abs(gap) < 1e-3

print("simplifying", flush=True)
sea = project(water_ll)
rivers = shapely.from_wkb(np.load(CACHE / "rivers.npy", allow_pickle=True))
joined, found = np.zeros(len(rivers), bool), True
reach = shapely.buffer(sea, 5)
while found:                              # those touching the sea, then those touching them, and so on
    new = ~joined & shapely.intersects(rivers, reach)
    found = new.any()
    joined |= new
    if found:
        reach = shapely.buffer(shapely.union_all(rivers[new]), 5)
print(f"{joined.sum()} of {len(rivers)} rivers join the sea, {shapely.area(rivers[joined]).sum() / 1e6:.0f} km2", flush=True)
# A little wider than mapped, so no thread of land is left where two pieces meet
land = shapely.difference(project(land_ll), shapely.union_all(shapely.buffer(rivers[joined], 2)))
city = project(shapely.segmentize(shapely.box(*CITY), 0.01))
fine = shapely.union_all(polygons(shapely.intersection(shapely.simplify(land, CITY_TOLERANCE), city), MIN_AREA[0]))
coarse = shapely.union_all(polygons(shapely.difference(shapely.simplify(land, REGION_TOLERANCE), city), MIN_AREA[1]))
land = shapely.union_all([fine, coarse], grid_size=0.1)
polys = polygons(land, MIN_AREA[0])

CACHE.mkdir(parents=True, exist_ok=True)
np.save(CACHE / "land.npy", np.array(shapely.to_wkb(polys)), allow_pickle=True)

# Shorelines: the land's edges, without the ones that only follow the region's border
frame = shapely.buffer(project(shapely.segmentize(box, 0.01)).exterior, 60)
lines = shapely.get_parts(shapely.line_merge(shapely.difference(shapely.MultiPolygon(polys).boundary, frame)))
segs = []
for line in lines:
    c = shapely.get_coordinates(line)
    d = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(c, axis=0).T))])
    segs.append(np.column_stack([c[:-1], c[1:], d[:-1]]))
segs = np.concatenate(segs).astype("<f4")
segs.tofile(OUT / "coast.bin")
print(f"{len(polys)} polygons, {len(segs)} shoreline segments")
