"""Shared paths and projection. World units are metres: x east, z south, centred on ORIGIN."""
import os
from pathlib import Path

from pyproj import Transformer

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
OUT = ROOT / "public" / "data"
SHARED = Path(os.environ.get("SHARED_DATA", ROOT.parent / "shared-data"))

ORIGIN = (-73.94, 40.73)  # lon, lat: about the middle of the subway
_to_utm = Transformer.from_crs(4326, 32618, always_xy=True)
_ox, _oy = _to_utm.transform(*ORIGIN)


def to_world(lon, lat):
    """lon/lat arrays -> (x, z) in metres from ORIGIN, UTM zone 18N, z pointing south"""
    x, y = _to_utm.transform(lon, lat)
    return x - _ox, _oy - y
