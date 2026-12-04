"""Check web/public/data against the export: decode the cubes exactly as the browser will, then compare.

    .venv/Scripts/python.exe scripts/validate_data.py
Exits non-zero if any check fails.
"""
import gzip, json, os, sys
import duckdb, numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DATA = os.path.join(ROOT, "web", "public", "data")
m = json.load(open(os.path.join(DATA, "manifest.json"), encoding="utf-8"))
fails = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f"  ({detail})" if detail else ""))
    if not ok:
        fails.append(name)


def load_cube(schema):
    buf = gzip.open(os.path.join(DATA, schema["file"])).read()
    return {c["name"]: np.frombuffer(buf, dtype=np.dtype(c["dtype"]).newbyteorder("<"),
                                     count=c["length"], offset=c["offset"]) for c in schema["columns"]}


bins = [f"b{k}" for k in range(len(m["definitions"]["bins"]["labels"]))]
ot = [f"b{k}" for k in m["definitions"]["on_time"]["bins"]]
l10 = [f"b{k}" for k in m["definitions"]["late10"]["bins"]]
H = m["headline"]

for key in ("stop", "time"):
    c = load_cube(m["cubes"][key])
    n = sum(c[b].astype(np.int64).sum() for b in bins)
    check(f"cube_{key}: total arrivals", n == m["counts"]["arrivals"], f"{n:,}")
    pct = 100 * sum(c[b].astype(np.int64).sum() for b in ot) / n
    check(f"cube_{key}: on-time %", abs(pct - H["on_time_pct"]) < 0.01, f"{pct:.2f} vs {H['on_time_pct']}")
    late = 100 * sum(c[b].astype(np.int64).sum() for b in l10) / n
    check(f"cube_{key}: >10 min late %", abs(late - H["late10_pct"]) < 0.01, f"{late:.2f} vs {H['late10_pct']}")

# Route-level on-time from the cube vs the export's own route_reliability view.
c = load_cube(m["cubes"]["stop"])
routes = json.load(open(os.path.join(DATA, "routes.json"), encoding="utf-8"))
n_r = np.zeros(len(routes)); ot_r = np.zeros(len(routes))
tot = sum(c[b].astype(np.int64) for b in bins); good = sum(c[b].astype(np.int64) for b in ot)
np.add.at(n_r, c["r"], tot); np.add.at(ot_r, c["r"], good)
mine = {routes[i]["id"]: (n_r[i], 100 * ot_r[i] / n_r[i]) for i in range(len(routes))}

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from exports import connect as connect_exports  # noqa: E402
con = connect_exports([os.path.join(ROOT, e) for e in m["exports"]])
ref = con.sql("SELECT route_id, n_arrivals, on_time_pct FROM route_reliability").df()
worst = max(abs(mine[r.route_id][1] - r.on_time_pct) for r in ref.itertuples())
same_n = all(mine[r.route_id][0] == r.n_arrivals for r in ref.itertuples())
check("per-route arrival counts match route_reliability", same_n and len(ref) == len(routes))
check("per-route on-time % match (within rounding)", worst <= 0.05, f"max diff {worst:.3f} pts")

# Hour profile: cube vs the export itself (6 AM and 5 PM spot checks; works for any export).
for hour in (6, 17):
    sel = c["hour"] == hour
    p = 100 * good[sel].sum() / tot[sel].sum()
    exp = con.sql(f"SELECT 100 * avg(on_time::int) FROM arrivals WHERE hour_local = {hour}").fetchall()[0][0]
    check(f"hour {hour:02d} on-time % vs export", abs(p - exp) < 0.01, f"{p:.2f} vs {exp:.2f}")

# Stop / route indexes in range, route_stops consistent.
stops = json.load(open(os.path.join(DATA, "stops.json"), encoding="utf-8"))
check("stop indexes in range", c["s"].max() < len(stops["id"]))
rs = json.load(open(os.path.join(DATA, "route_stops.json"), encoding="utf-8"))
pairs_cube = set(zip(c["r"].tolist(), c["dir"].tolist(), c["s"].tolist()))
check("route_stops covers every route/dir/stop in cube", pairs_cube == set(zip(rs["r"], rs["dir"], rs["s"])),
      f"{len(pairs_cube):,} pairs")

# Alerts.
alerts = json.load(open(os.path.join(DATA, "alerts.json"), encoding="utf-8"))
cx = [a for a in alerts if a["cat"] == "cancellation"]
check("cancellations parsed", len(cx) >= 90, f"{len(cx)}")
check("every alert maps to >=1 route", all(a["routes"] for a in alerts))
lag = [ (np.datetime64(a["when"]) - np.datetime64(a["posted"])).astype(int) / 60 for a in cx]
check("cancellation time within -6h..+24h of posting", all(-6 <= x <= 24 for x in lag),
      f"range {min(lag):.1f}h .. {max(lag):.1f}h")

print("\nALL PASS" if not fails else f"\n{len(fails)} FAILED: {fails}")
sys.exit(1 if fails else 0)
