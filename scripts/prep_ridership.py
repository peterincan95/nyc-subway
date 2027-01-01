"""MTA origin-destination CSV -> public/data/stations.json, totals.bin and one file per day and hour.

od/<day>/<HH>.bin   Uint16 x 4 per station pair, busiest first: [a, b, riders a->b, riders b->a]
                    a < b index stations.json; riders are in steps of the hour's "step" in stations.json
totals.bin          Float32, [day][hour][station][departures, arrivals]

Reads the week (SubwayTraffic*.csv) or, without one, the single days (MTA_Subway_Origin-Destination*.csv).
Every day of the week found becomes a day. Run prep_terrain.py --stations afterwards, for the heights.
Run: python -u scripts/prep_ridership.py
"""
import json
import re
import shutil

import numpy as np
import pandas as pd

from common import DATA, OUT, to_world

DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
COLS = {
    "Day of Week": "day", "Hour of Day": "hour",
    "Origin Station Complex ID": "o", "Destination Station Complex ID": "d",
    "Origin Station Complex Name": "o_name", "Destination Station Complex Name": "d_name",
    "Estimated Average Ridership": "riders",
}

files = sorted(DATA.glob("SubwayTraffic*.csv")) or sorted(DATA.glob("MTA_Subway_Origin-Destination*.csv"))
CHUNK = 1_000_000
TYPES = {"Day of Week": "category", "Hour of Day": "int8", "Origin Station Complex ID": "int16", "Destination Station Complex ID": "int16",
         "Origin Station Complex Name": "category", "Destination Station Complex Name": "category"}
parts, names = [], {}
for i, f in enumerate(files, 1):
    print(f"reading {i}/{len(files)} {f.name}", flush=True)
    size = f.stat().st_size
    with open(f, "rb") as raw:
        # Large numbers are written "1,066.9434"
        for part in pd.read_csv(raw, usecols=list(COLS), dtype=TYPES, thousands=",", chunksize=CHUNK):
            part = part.rename(columns=COLS)
            names |= dict(zip(part.d, part.d_name)) | dict(zip(part.o, part.o_name))
            parts.append(part.drop(columns=["o_name", "d_name"]).astype({"day": str}))
            print(f"  {min(raw.tell() / size, 1):.0%}", flush=True)
df = pd.concat(parts, ignore_index=True)
assert not df.duplicated(["day", "hour", "o", "d"]).any(), "the same day, hour and pair appears twice"
days = [d for d in DAYS if d in set(df.day)]

# ---- Stations: one per complex, placed at the mean of its stations
feats = json.loads(next(DATA.glob("MTA_Subway_Stations_*.geojson")).read_text(encoding="utf8"))["features"]
st = pd.DataFrame([{**f["properties"], "lon": f["geometry"]["coordinates"][0], "lat": f["geometry"]["coordinates"][1]} for f in feats])
st["complex_id"] = st.complex_id.astype(int)
# The Staten Island Railway is left out: the source has next to none of its riders (about one in the week of September 2026)
outside = set(st.complex_id[st.borough == "SI"])
cut = df.o.isin(outside) | df.d.isin(outside)
print(f"Staten Island: {cut.sum()} rows left out, {df.riders[cut].sum():.1f} riders", flush=True)
df = df[~cut].copy()
used = np.union1d(df.o.unique(), df.d.unique())
missing = set(used) - set(st.complex_id)
assert not missing, f"complexes with ridership but no station: {missing}"
# The ridership file names each complex with its routes: "Fulton St (2,3,4,5,A,C,J,Z)"
stations = []
for cid in used:
    g = st[st.complex_id == cid]
    x, z = to_world(g.lon.mean(), g.lat.mean())
    name, routes = re.fullmatch(r"(.+?) \(([^()]*)\)", names[cid]).groups()
    stations.append({"id": int(cid), "name": name, "borough": g.borough.iloc[0],
                     "routes": routes.split(","), "x": round(x, 1), "z": round(z, 1)})
n = len(stations)
index = pd.Series(np.arange(n), index=used)
df["a"], df["b"] = df.o.map(index).to_numpy(), df.d.map(index).to_numpy()

# ---- Hours
shutil.rmtree(OUT / "od", ignore_errors=True)
totals = np.zeros((len(days), 24, n, 2), np.float32)
hours_meta, done, worst = {}, 0, 0
by_hour = dict(list(df.groupby(["day", "hour"])[["a", "b", "riders"]]))
for di, day in enumerate(days):
    folder = OUT / "od" / day.lower()
    folder.mkdir(parents=True)
    counts = []
    for h in range(24):
        r = by_hour[day, h]
        step = float(r.riders.max()) / 65535        # the hour's own, so quiet hours stay exact
        m = np.zeros((n, n))
        m[r.a, r.b] = r.riders
        totals[di, h, :, 0], totals[di, h, :, 1] = m.sum(1), m.sum(0)
        a, b = np.nonzero(np.triu(m + m.T, 1))
        ab, ba = m[a, b], m[b, a]
        order = np.argsort(-(ab + ba), kind="stable")
        rec = np.stack([a, b, np.rint(ab / step), np.rint(ba / step)], 1)[order].astype("<u2")
        rec.tofile(folder / f"{h:02d}.bin")
        err = abs(rec[:, 2:].sum(dtype=np.int64) * step / r.riders.sum() - 1)     # from rounding to steps
        assert err < 1e-3, f"{day} {h}: riders are off by {err:.2%}"
        worst = max(worst, err)
        counts.append({"pairs": len(rec), "riders": round(float(r.riders.sum())), "step": step})
        done += 1
    print(f"{done}/{len(days) * 24} hours: {day}, {sum(c['riders'] for c in counts):,} riders", flush=True)
    hours_meta[day.lower()] = counts

assert abs(totals[..., 0].sum() - df.riders.sum()) < 50 and abs(totals[..., 1].sum() - df.riders.sum()) < 50
totals.astype("<f4").tofile(OUT / "totals.bin")
meta = {"days": [{"id": d.lower(), "hours": hours_meta[d.lower()]} for d in days],
        "maxStationRiders": round(float(totals.max())), "stations": stations}
(OUT / "stations.json").write_text(json.dumps(meta, separators=(",", ":"), ensure_ascii=False), encoding="utf8")
print(f"{n} stations, {len(days)} day(s), {df.riders.sum():,.0f} riders; an hour is off by {worst:.3%} at most from rounding")
