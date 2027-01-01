"""MTA origin-destination CSV -> public/data/stations.json, totals.bin and one file per day and hour.

od/<day>/<HH>.bin   Uint16 x 4 per station pair, busiest first: [a, b, riders a->b, riders b->a]
                    a < b index stations.json; riders are in steps of meta's riderStep
totals.bin          Float32, [day][hour][station][departures, arrivals]

Every day of the week found in the CSV(s) becomes a day, so a week only needs more rows.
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

files = sorted(DATA.glob("MTA_Subway_Origin-Destination*.csv"))
parts = []
for i, f in enumerate(files, 1):
    print(f"reading {i}/{len(files)} {f.name}", flush=True)
    parts.append(pd.read_csv(f, usecols=list(COLS)).rename(columns=COLS))
df = pd.concat(parts, ignore_index=True)
assert not df.duplicated(["day", "hour", "o", "d"]).any(), "the same day, hour and pair appears twice"
days = [d for d in DAYS if d in set(df.day)]

# ---- Stations: one per complex, placed at the mean of its stations
feats = json.loads(next(DATA.glob("MTA_Subway_Stations_*.geojson")).read_text(encoding="utf8"))["features"]
st = pd.DataFrame([{**f["properties"], "lon": f["geometry"]["coordinates"][0], "lat": f["geometry"]["coordinates"][1]} for f in feats])
st["complex_id"] = st.complex_id.astype(int)
used = np.union1d(df.o.unique(), df.d.unique())
missing = set(used) - set(st.complex_id)
assert not missing, f"complexes with ridership but no station: {missing}"
# The ridership file names each complex with its routes: "Fulton St (2,3,4,5,A,C,J,Z)"
names = {**dict(zip(df.d, df.d_name)), **dict(zip(df.o, df.o_name))}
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
step = float(df.riders.max()) / 65535
shutil.rmtree(OUT / "od", ignore_errors=True)
totals = np.zeros((len(days), 24, n, 2), np.float32)
hours_meta, done = {}, 0
for di, day in enumerate(days):
    folder = OUT / "od" / day.lower()
    folder.mkdir(parents=True)
    counts = []
    for h in range(24):
        r = df[(df.day == day) & (df.hour == h)]
        m = np.zeros((n, n))
        m[r.a, r.b] = r.riders
        totals[di, h, :, 0], totals[di, h, :, 1] = m.sum(1), m.sum(0)
        a, b = np.nonzero(np.triu(m + m.T, 1))
        ab, ba = m[a, b], m[b, a]
        order = np.argsort(-(ab + ba), kind="stable")
        rec = np.stack([a, b, np.rint(ab / step), np.rint(ba / step)], 1)[order].astype("<u2")
        rec.tofile(folder / f"{h:02d}.bin")
        err = abs(rec[:, 2:].sum(dtype=np.int64) * step - r.riders.sum())
        assert err < 20, f"{day} {h}: lost {err} riders"
        counts.append({"pairs": len(rec), "riders": round(float(r.riders.sum()))})
        done += 1
        print(f"{done}/{len(days) * 24} {day} {h:02d}:00  {len(rec):>6} pairs  {counts[-1]['riders']:>7} riders", flush=True)
    hours_meta[day.lower()] = counts

assert abs(totals[..., 0].sum() - df.riders.sum()) < 50 and abs(totals[..., 1].sum() - df.riders.sum()) < 50
totals.astype("<f4").tofile(OUT / "totals.bin")
meta = {"days": [{"id": d.lower(), "hours": hours_meta[d.lower()]} for d in days],
        "riderStep": step, "maxStationRiders": round(float(totals.max())), "stations": stations}
(OUT / "stations.json").write_text(json.dumps(meta, separators=(",", ":"), ensure_ascii=False), encoding="utf8")
print(f"{n} stations, {len(days)} day(s), {df.riders.sum():,.0f} riders")
