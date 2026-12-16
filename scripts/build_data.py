"""Build the browser data for the NJT bus Visual Analytics System.

Reads one export folder (njt_bus_<from>_<to>/) and writes small, pre-aggregated files to web/public/data/.
Re-run it whenever a newer export arrives; by default it combines every export folder it finds
(consecutive time windows, see scripts/exports.py).

    .venv/Scripts/python.exe scripts/build_data.py [--export PATH] [--out PATH]

Outputs (definitions in the docstrings below):
    manifest.json        coverage, definitions, cube schemas, headline numbers
    routes.json          route dimension (index -> id, names, volume)
    stops.json           stop dimension (index -> id, name, lat, lon), columnar
    route_stops.json     stop order along each route+direction (for the delay profile)
    route_lines.geojson  simplified route geometry (one shape per route+direction)
    alerts.json          service alerts as events; cancellations parsed to a departure time
    cube_stop.gz.bin     route x dir x stop x hour x daytype -> delay-bin counts  (map, profile, heatmap, histogram)
    cube_time.gz.bin     route x dir x calendar date x hour  -> delay-bin counts  (disruptions timeline)
"""
from __future__ import annotations

import argparse
import datetime as dt
import glob
import gzip
import json
import os
import re
import sys
import time

import duckdb
import numpy as np
import pandas as pd
from shapely.geometry import LineString

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from exports import connect as connect_exports, find_exports  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
TZ = "America/New_York"

# Delay bins in seconds (+ late, - early). Upper edge inclusive, so "on time" (-60..+300, inclusive,
# the export's definition) is exactly bins 2+3+4.
BIN_EDGES_S = [-300, -60, 60, 180, 300, 600, 900, 1200, 1800, 2700]
BIN_LABELS = ["< -5", "-5 to -1", "-1 to +1", "+1 to +3", "+3 to +5", "+5 to +10",
              "+10 to +15", "+15 to +20", "+20 to +30", "+30 to +45", "> +45"]
N_BINS = len(BIN_LABELS)
ON_TIME_BINS = [2, 3, 4]
LATE10_BINS = [6, 7, 8, 9, 10]          # more than 10 minutes late


def bin_case(col: str) -> str:
    parts = [f"WHEN {col} < {BIN_EDGES_S[0]} THEN 0", f"WHEN {col} < {BIN_EDGES_S[1]} THEN 1"]
    parts += [f"WHEN {col} <= {e} THEN {i + 2}" for i, e in enumerate(BIN_EDGES_S[2:])]
    return "CASE " + " ".join(parts) + f" ELSE {N_BINS - 1} END"


def newest_export() -> str:
    cands = sorted(d for d in glob.glob(os.path.join(ROOT, "njt_bus_*")) if os.path.isdir(d))
    if not cands:
        sys.exit("No njt_bus_* export folder found next to scripts/")
    return cands[-1]


def route_sort_key(short: str):
    m = re.match(r"(\d+)(.*)", short or "")
    return (0, int(m.group(1)), m.group(2)) if m else (1, 0, short or "")


def smallest_uint(maxval: int) -> str:
    for t in ("uint8", "uint16", "uint32"):
        if maxval <= np.iinfo(t).max:
            return t
    raise ValueError(maxval)


def write_cube(df: pd.DataFrame, dtypes: dict[str, str], path: str) -> dict:
    """Column-major binary: each column contiguous, 8-byte aligned, then gzip. Schema goes in the manifest."""
    cols, blob, offset = [], bytearray(), 0
    for name, dtype in dtypes.items():
        arr = df[name].to_numpy()
        if dtype == "auto":
            dtype = smallest_uint(int(arr.max()) if len(arr) else 0)
        a = np.ascontiguousarray(arr.astype(dtype))
        assert np.array_equal(a.astype("int64"), arr.astype("int64")), f"overflow in {name}"
        raw = a.astype(a.dtype.newbyteorder("<")).tobytes()
        cols.append({"name": name, "dtype": dtype, "offset": offset, "length": len(a)})
        blob += raw
        pad = (-len(blob)) % 8
        blob += b"\0" * pad
        offset = len(blob)
    with gzip.open(path, "wb", compresslevel=9) as f:
        f.write(bytes(blob))
    return {"file": os.path.basename(path), "rows": len(df), "bytes_raw": len(blob),
            "bytes_gz": os.path.getsize(path), "columns": cols}


def write_json(obj, path: str):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, separators=(",", ":"), ensure_ascii=False)


# --------------------------------------------------------------------------- alerts

BUS_RE = re.compile(r"^\s*bus\s+routes?\b", re.I)
RAIL_RE = re.compile(r"\b(?:HBLR|NLR|River Line|Light Rail|trains?)\b", re.I)
_TRIP = (r"the\s+(?P<time>\d{1,2}:\d{2}\s*[AP]\.?M\.?)\s+(?P<kind>departure|arrival)\s+"
         r"(?:(?:from|into|to|at)\s+)?(?P<p1>.+?)(?:\s+(?:to|from)\s+(?P<p2>.+?))?,?\s+")
CANCEL_RE = re.compile(_TRIP + r"(?:will\s+not|did\s+not|won't)\s+operate"
                       r"(?:\s+due(?:\s+to)?\s+(?P<cause>[^.]+))?", re.I)
REINSTATE_RE = re.compile(_TRIP + r"will\s+operate\b", re.I)    # "Update: ... will operate today" undoes a cancel
RESOLVED_RE = re.compile(r"on or close to schedule|resumed (?:its )?regular|regular route after", re.I)


def parse_alerts(con, route_index: dict[str, int]) -> tuple[list[dict], dict]:
    df = con.sql(f"""
        SELECT alert_id, category, header, description, route_ids,
               timezone('{TZ}', first_seen) AS fs, timezone('{TZ}', last_seen) AS ls, n_obs
        FROM alerts""").df()
    stats = {"rows_in": len(df)}
    df["description"] = df["description"].fillna("").str.strip()
    df["routes"] = df["route_ids"].apply(lambda ids: sorted({route_index[r] for r in ids if r in route_index}))
    is_rail = df["description"].str.contains(RAIL_RE) & ~df["description"].str.contains(BUS_RE)
    keep = (df["routes"].str.len() > 0) & ~is_rail
    stats["dropped_rail_or_unmapped"] = int((~keep).sum())
    df = df[keep].copy()

    def trip_when(m, fs):
        t = dt.datetime.strptime(re.sub(r"[.\s]", "", m["time"]).upper(), "%I:%M%p").time()
        when = dt.datetime.combine(fs.date(), t)
        if when < fs - dt.timedelta(hours=3):          # e.g. posted 23:18 about a 12:20 AM departure
            when += dt.timedelta(days=1)
        return when

    cancels, others, reinstated = [], [], set()
    for r in df.itertuples():
        fs = r.fs.to_pydatetime()
        m = CANCEL_RE.search(r.description)
        if not m and (mr := REINSTATE_RE.search(r.description)):
            reinstated.add((tuple(r.routes), trip_when(mr, fs).strftime("%Y-%m-%dT%H:%M")))
        if m:
            when = trip_when(m, fs)
            kind = m["kind"].lower()
            origin, dest = (m["p1"], m["p2"]) if kind == "departure" else (m["p2"], m["p1"])
            cancels.append({
                "cat": "cancellation", "routes": r.routes, "when": when.strftime("%Y-%m-%dT%H:%M"),
                "kind": kind, "origin": (origin or "").strip(" ,"), "dest": (dest or "").strip(" ,"),
                "cause": (m["cause"] or "").strip(" ,").lower() or None,
                "posted": fs.strftime("%Y-%m-%dT%H:%M"), "until": r.ls.strftime("%Y-%m-%dT%H:%M"),
                "text": r.description})
        else:
            cat = ("reinstated" if REINSTATE_RE.search(r.description)
                   else "resolved" if RESOLVED_RE.search(r.description) else r.category)
            if cat == "cancellation":
                cat = "other"                          # unparseable cancellation text; keep, but unplaced
            others.append({"cat": cat, "routes": r.routes, "start": r.fs, "end": r.ls,
                           "header": r.header, "text": r.description})

    # Dedupe cancellations re-published under new content hashes.
    seen, uniq, n_undone = set(), [], 0
    for c in sorted(cancels, key=lambda c: c["posted"]):
        k = (tuple(c["routes"]), c["when"], c["origin"].lower())
        if k in seen:
            continue
        seen.add(k)
        if (tuple(c["routes"]), c["when"]) in reinstated:
            n_undone += 1                                # NJT later said this trip will operate after all
            continue
        uniq.append(c)
    stats["cancellations_parsed"] = len(cancels)
    stats["reinstatement_notices"] = len(reinstated)
    stats["cancellations_reinstated"] = n_undone
    stats["cancellations_unique"] = len(uniq)

    # Merge non-cancellation alerts that share text and start within 15 min (one event, many routes:
    # e.g. "PABT delays due to Lincoln Tunnel traffic" is published once per affected route).
    events = []
    for _, g in pd.DataFrame(others).sort_values(["text", "start"]).groupby("text", sort=False) if others else []:
        cur = None
        for r in g.itertuples():
            if cur is not None and r.start - cur["_last_start"] <= pd.Timedelta(minutes=15):
                cur["routes"] |= set(r.routes)
                cur["end"] = max(cur["end"], r.end)
                cur["_last_start"] = r.start
                continue
            if cur is not None:
                events.append(cur)
            cur = {"cat": r.cat, "routes": set(r.routes), "start": r.start, "end": r.end,
                   "header": r.header, "text": r.text, "_last_start": r.start}
        if cur is not None:
            events.append(cur)
    for e in events:
        e["routes"] = sorted(e["routes"])
        e["start"] = e["start"].strftime("%Y-%m-%dT%H:%M")
        e["end"] = e["end"].strftime("%Y-%m-%dT%H:%M")
        del e["_last_start"]
    events.sort(key=lambda e: e["start"])
    stats["events"] = len(events)
    stats["events_by_cat"] = pd.Series([e["cat"] for e in events]).value_counts().to_dict() if events else {}
    uniq.sort(key=lambda c: c["when"])
    return uniq + events, stats


# --------------------------------------------------------------------------- main

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--export", action="append", default=None,
                    help="export folder; repeat for several (default: every export folder, combined)")
    ap.add_argument("--out", default=os.path.join(ROOT, "web", "public", "data"))
    ap.add_argument("--simplify-deg", type=float, default=0.0001, help="route line tolerance (~10 m)")
    args = ap.parse_args()
    exports = [os.path.abspath(e) for e in args.export] if args.export else find_exports(ROOT)
    export = exports[-1]
    os.makedirs(args.out, exist_ok=True)
    t0 = time.time()
    print("exports:\n  " + "\n  ".join(exports) + f"\nout:    {args.out}")

    con = connect_exports(exports)

    # Base table: observed arrivals, coded.
    con.execute(f"""
        CREATE TEMP TABLE a AS
        SELECT route_id, direction_id::UTINYINT AS dir, stop_id, service_date,
               CAST(sched_local AS DATE) AS cal_date,                          -- wall-clock date of the arrival
               hour_local::UTINYINT AS hour,
               (dayofweek(service_date) IN (0, 6))::UTINYINT AS daytype,      -- 0 weekday, 1 weekend
               delay_est_s AS d, {bin_case('delay_est_s')}::UTINYINT AS bin,
               dist_mi, stop_sequence, stop_name, stop_lat, stop_lon, trip_id
        FROM arrivals""")
    n_arr = con.sql("SELECT count(*) FROM a").fetchall()[0][0]
    print(f"arrivals: {n_arr:,}")

    # ---- dimensions
    routes = con.sql("""
        SELECT a.route_id, any_value(r.route_short_name) AS short, any_value(r.route_long_name) AS long,
               count(*) AS n, count(DISTINCT (service_date, trip_id)) AS trips   -- trip runs: NJT reuses trip_ids day to day
        FROM a LEFT JOIN routes r USING (route_id) GROUP BY 1""").df()
    routes["short"] = routes["short"].fillna(routes["route_id"])
    routes["long"] = routes["long"].fillna("")
    routes = routes.iloc[sorted(range(len(routes)), key=lambda i: route_sort_key(routes.short[i]))].reset_index(drop=True)
    routes["idx"] = np.arange(len(routes))
    route_index = dict(zip(routes.route_id, routes.idx))

    stops = con.sql("""
        SELECT stop_id, any_value(stop_name) AS name, round(any_value(stop_lat), 5) AS lat,
               round(any_value(stop_lon), 5) AS lon, count(*) AS n
        FROM a GROUP BY 1 ORDER BY 1""").df()
    stops["idx"] = np.arange(len(stops))

    dates = con.sql("""
        SELECT service_date, dayname(service_date) AS dow, (dayofweek(service_date) IN (0,6)) AS weekend,
               count(*) AS n, count(DISTINCT hour) AS hours
        FROM a GROUP BY ALL ORDER BY 1""").df()
    dates["idx"] = np.arange(len(dates))
    # A day is partial when collection didn't cover all of it: the service day before collection
    # started (its after-midnight tail only), and the last day if collection stopped before midnight.
    # Low-service days (Sundays, holidays) are NOT partial: fewer buses ran, but every hour was recorded.
    c0, c1 = con.sql(f"""SELECT min(timezone('{TZ}', fetch_ts)), max(timezone('{TZ}', fetch_ts))
                         FROM snapshots WHERE feed = 'trip_updates'""").fetchall()[0]
    sd = pd.to_datetime(dates.service_date).dt.date
    dates["partial"] = (sd < c0.date()) | ((sd >= c1.date()) & (c1.hour < 23)) | (dates["hours"] < 12)

    con.register("routes_dim", routes[["route_id", "idx"]].rename(columns={"idx": "r"}))
    con.register("stops_dim", stops[["stop_id", "idx"]].rename(columns={"idx": "s"}))
    con.register("dates_dim", dates[["service_date", "idx"]].rename(columns={"idx": "t"}))
    # Calendar (wall-clock) dates for the timeline: an arrival at 01:00 on Nov 7 belongs to service day
    # Nov 6 but happened on Nov 7, and the timeline is drawn in real time.
    cal = con.sql("""SELECT cal_date, dayname(cal_date) AS dow, (dayofweek(cal_date) IN (0,6)) AS weekend,
                            count(*) AS n, count(DISTINCT hour) AS hours FROM a GROUP BY ALL ORDER BY 1""").df()
    cal["idx"] = np.arange(len(cal))
    con.register("cal_dim", cal[["cal_date", "idx"]].rename(columns={"idx": "t"}))

    bins_sql = ", ".join(f"sum((bin = {k})::INT) AS b{k}" for k in range(N_BINS))
    bin_cols = {f"b{k}": "auto" for k in range(N_BINS)}

    # ---- cube_stop: route x dir x stop x hour x daytype
    cube_stop = con.sql(f"""
        SELECT r, dir, s, hour, daytype, {bins_sql}, sum(d)::BIGINT AS sum_delay_s
        FROM a JOIN routes_dim USING (route_id) JOIN stops_dim USING (stop_id)
        GROUP BY ALL ORDER BY r, dir, s, daytype, hour""").df()
    schema_stop = write_cube(cube_stop, {"r": "auto", "dir": "uint8", "s": "auto", "hour": "uint8",
                                         "daytype": "uint8", **bin_cols, "sum_delay_s": "int32"},
                             os.path.join(args.out, "cube_stop.gz.bin"))
    print(f"cube_stop: {len(cube_stop):,} rows, {schema_stop['bytes_gz']/1e6:.1f} MB gz")

    # ---- cube_time: route x dir x date x hour
    cube_time = con.sql(f"""
        SELECT r, dir, t, hour, {bins_sql}, sum(d)::BIGINT AS sum_delay_s, count(DISTINCT trip_id) AS trips
        FROM a JOIN routes_dim USING (route_id) JOIN cal_dim USING (cal_date)
        GROUP BY ALL ORDER BY r, dir, t, hour""").df()
    schema_time = write_cube(cube_time, {"r": "auto", "dir": "uint8", "t": "uint8", "hour": "uint8",
                                         **bin_cols, "sum_delay_s": "int32", "trips": "auto"},
                             os.path.join(args.out, "cube_time.gz.bin"))
    print(f"cube_time: {len(cube_time):,} rows, {schema_time['bytes_gz']/1e6:.2f} MB gz")

    # ---- stop order along each route + direction (branches share one axis: median distance)
    rs = con.sql("""
        SELECT r, dir, s, round(median(dist_mi), 3) AS dist_mi, median(stop_sequence)::INT AS seq, count(*) AS n
        FROM a JOIN routes_dim USING (route_id) JOIN stops_dim USING (stop_id)
        GROUP BY ALL ORDER BY r, dir, dist_mi, seq""").df()
    write_json({c: rs[c].tolist() for c in ["r", "dir", "s", "dist_mi", "seq", "n"]},
               os.path.join(args.out, "route_stops.json"))

    # ---- route lines (most common shape per route+direction), simplified
    lines = con.sql("SELECT route_id, direction_id, shape_id, shape_pt_sequence, lat, lon FROM route_lines "
                    "ORDER BY route_id, direction_id, shape_pt_sequence").df()
    feats, pts_in, pts_out = [], 0, 0
    for (rid, d), g in lines.groupby(["route_id", "direction_id"], sort=False):
        if rid not in route_index or len(g) < 2:
            continue
        ls = LineString(list(zip(g.lon, g.lat))).simplify(args.simplify_deg, preserve_topology=False)
        coords = [[round(x, 5), round(y, 5)] for x, y in ls.coords]
        pts_in += len(g); pts_out += len(coords)
        feats.append({"type": "Feature", "properties": {"r": int(route_index[rid]), "dir": int(d)},
                      "geometry": {"type": "LineString", "coordinates": coords}})
    write_json({"type": "FeatureCollection", "features": feats}, os.path.join(args.out, "route_lines.geojson"))
    print(f"route_lines: {len(feats)} lines, {pts_in:,} -> {pts_out:,} points")

    # ---- alerts
    alerts, alert_stats = parse_alerts(con, route_index)
    write_json(alerts, os.path.join(args.out, "alerts.json"))
    print(f"alerts: {alert_stats}")

    # ---- dimension files
    write_json([{"id": r.route_id, "short": r.short, "long": r.long, "n": int(r.n), "trips": int(r.trips)}
                for r in routes.itertuples()], os.path.join(args.out, "routes.json"))
    write_json({"id": stops.stop_id.tolist(), "name": stops.name.tolist(), "lat": stops.lat.tolist(),
                "lon": stops.lon.tolist(), "n": stops.n.tolist()}, os.path.join(args.out, "stops.json"))

    # ---- headline numbers (from the base table, used to validate the cubes)
    h = con.sql("""SELECT count(*) n, avg((d BETWEEN -60 AND 300)::INT) on_time, median(d)/60.0 med_min,
                          avg((d > 600)::INT) late10, quantile_cont(d, 0.9)/60.0 p90_min FROM a""").df().iloc[0]
    coverage = con.sql(f"""SELECT min(timezone('{TZ}', fetch_ts)) a, max(timezone('{TZ}', fetch_ts)) b
                           FROM snapshots WHERE feed='trip_updates'""").df().iloc[0]

    manifest = {
        "export": " + ".join(os.path.basename(e) for e in exports),
        "exports": [os.path.relpath(e, ROOT).replace("\\", "/") for e in exports],
        "built_at": dt.datetime.now().isoformat(timespec="seconds"),
        "collection_local": [str(coverage.a)[:16], str(coverage.b)[:16]],
        "timezone": TZ,
        "definitions": {
            "arrival": "Observed arrival: the stop dropped out of NJT's real-time feed after the bus passed it "
                       "(stop_events.gone_reason = 'stop_dropped' and delay_valid).",
            "delay": "delay_est_s = estimated actual arrival - scheduled arrival, seconds (+ late).",
            "hour": "Local hour of the SCHEDULED arrival.",
            "daytype": {"0": "weekday", "1": "weekend"},
            "on_time": {"min_s": -60, "max_s": 300, "bins": ON_TIME_BINS,
                        "label": "On time = 1 min early to 5 min late"},
            "late10": {"bins": LATE10_BINS, "label": "More than 10 min late"},
            "bins": {"edges_s": BIN_EDGES_S, "labels": BIN_LABELS,
                     "rule": "bin0: d < -300; bin1: d < -60; bin k>=2: d <= edges_s[k] (upper edge inclusive)"},
        },
        "dates": [{"idx": int(r.idx), "date": str(r.service_date)[:10], "dow": r.dow, "weekend": bool(r.weekend),
                   "n": int(r.n), "hours": int(r.hours), "partial": bool(r.partial)} for r in dates.itertuples()],
        "cal_dates": [{"idx": int(r.idx), "date": str(r.cal_date)[:10], "dow": r.dow, "weekend": bool(r.weekend),
                       "n": int(r.n), "hours": int(r.hours)} for r in cal.itertuples()],
        "counts": {"arrivals": int(n_arr), "routes": len(routes), "stops": len(stops), "alerts": len(alerts)},
        "headline": {"on_time_pct": round(100 * h.on_time, 2), "median_delay_min": round(h.med_min, 2),
                     "late10_pct": round(100 * h.late10, 2), "p90_delay_min": round(h.p90_min, 2)},
        "alerts_parse": alert_stats,
        "cubes": {"stop": schema_stop, "time": schema_time},
        "files": ["routes.json", "stops.json", "route_stops.json", "route_lines.geojson", "alerts.json",
                  "cube_stop.gz.bin", "cube_time.gz.bin"],
    }
    write_json(manifest, os.path.join(args.out, "manifest.json"))
    total = sum(os.path.getsize(os.path.join(args.out, f)) for f in manifest["files"] + ["manifest.json"])
    print(f"done in {time.time() - t0:.0f}s, web/public/data total {total/1e6:.1f} MB")


if __name__ == "__main__":
    main()
