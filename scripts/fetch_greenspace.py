"""Parks and other green land from OpenStreetMap (Overpass) -> data/osm_green.json, for prep_greenspace.py.
Delete the file to fetch again.

Run: python -u scripts/fetch_greenspace.py
"""
import json
import urllib.parse
import urllib.request

from common import DATA

REGION = "39.85,-75.15,41.55,-72.75"      # as REGION in prep_basemap.py
CITY = "40.45,-74.33,40.98,-73.60"        # kept in detail
# m round the outside: smaller places are left out
CITY_LENGTH, REGION_LENGTH = 250, 3000
KINDS = ('[leisure~"^(park|golf_course|nature_reserve|dog_park)$"]', '[landuse~"^(cemetery|forest|recreation_ground|village_green)$"]',
         '[boundary~"^(national_park|protected_area)$"]', '[amenity=grave_yard]')
URL = "https://overpass-api.de/api/interpreter"


def fetch(box, length):
    parts = "".join(f"way{k}({box})(if:length()>{length});relation{k}({box})(if:length()>{length});" for k in KINDS)
    query = f"[out:json][timeout:170];({parts});out geom;"
    req = urllib.request.Request(URL, urllib.parse.urlencode({"data": query}).encode(), {"User-Agent": "basemap-prep"})
    with urllib.request.urlopen(req, timeout=180) as r:
        found = json.loads(r.read())
    assert "remark" not in found, found["remark"]
    print(f"{len(found['elements'])} areas", flush=True)
    return found["elements"]


raw = DATA / "osm_green.json"
if raw.exists():
    print(f"{raw} is there already")
else:
    both = {}
    for i, (name, box, length) in enumerate((("city", CITY, CITY_LENGTH), ("region", REGION, REGION_LENGTH)), 1):
        print(f"{i}/2 downloading the {name}", flush=True)
        both |= {(e["type"], e["id"]): e for e in fetch(box, length)}
    raw.write_text(json.dumps({"elements": list(both.values())}), encoding="utf8")
    print(f"{len(both)} areas, {raw.stat().st_size / 1e6:.0f} MB")
