"""Spot-check the export's arrival times against GPS, for trips leaving a hub in the rush hours.

The export's arrival time for a stop is the last prediction before the stop dropped out of NJ Transit's
feed (the "frozen" time). This script asks: when did the bus actually pass that stop, according to its
own GPS pings? For each observed stop on a leaving trip it finds the moment the bus's GPS track came
closest to the stop (interpolated between consecutive pings) and compares it with the export's time.

    .venv/Scripts/python.exe scripts/check_gps_arrivals.py [--export DIR ...] [--gtfs ZIP] [--stops-per-trip 8]

Output: a summary per hub x rush period on screen, and analysis/gps_check/{matches.csv, summary.csv}.

Definitions (same as the proposal):
  hub            every stop within 300 m of the terminal
  leaving trip   a trip run whose route shape starts at a hub (the export rarely observes origin stops,
                 so the origin comes from the trip's shape; cross-checked against a GTFS timetable)
  rush hours     scheduled departure 6:00-8:59 (AM) or 16:00-18:59 (PM), all days
"""
from __future__ import annotations

import argparse
import glob
import io
import os
import zipfile

import sys

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from exports import connect as connect_exports, find_exports  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
HUBS = {"JSQ": ("Journal Square", 40.7331, -74.0629), "PABT": ("Port Authority", 40.7569, -73.9906)}
HUB_RADIUS_M = 300
MAX_PERP_M = 75          # the GPS track must pass within this distance of the stop
MAX_PING_GAP_S = 180     # don't interpolate across longer GPS gaps
WINDOW_MIN = 60          # look for GPS within +-60 min of the export's arrival time
EPOCH = pd.Timestamp("1970-01-01", tz="UTC")
ORIGIN_MI = 0.05         # a stop this close to the trip's start is its origin: compare departure, not pass


def newest(pattern, dirs=False):
    c = sorted(p for p in glob.glob(pattern) if os.path.isdir(p) == dirs)
    return c[-1] if c else None


def haversine_m(lat1, lon1, lat2, lon2):
    p1, p2 = np.radians(lat1), np.radians(lat2)
    a = np.sin((p2 - p1) / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(np.radians(lon2 - lon1) / 2) ** 2
    return 6371000 * 2 * np.arcsin(np.sqrt(a))


def gtfs_csv(z, name, **kw):
    with z.open(name) as f:
        return pd.read_csv(io.TextIOWrapper(f, encoding="utf-8-sig"), **kw)


def gps_pass_times(ev: pd.DataFrame, pings: pd.DataFrame) -> pd.DataFrame:
    """For each stop event, the interpolated time the GPS track passed closest to the stop."""
    out = []
    pg = {k: g.sort_values("vehicle_ts") for k, g in pings.groupby("trip_id")}
    for r in ev.itertuples():
        g = pg.get(r.trip_id)
        if g is None:
            continue
        t0 = r.arrival_est_ts - pd.Timedelta(minutes=WINDOW_MIN)
        t1 = r.arrival_est_ts + pd.Timedelta(minutes=WINDOW_MIN)
        g = g[(g.vehicle_ts >= t0) & (g.vehicle_ts <= t1)]
        if len(g) < 2:
            continue
        # local planar coordinates in metres around the stop
        k = np.cos(np.radians(r.stop_lat))
        x = (g.lon.to_numpy() - r.stop_lon) * 111320 * k
        y = (g.lat.to_numpy() - r.stop_lat) * 110540
        t = (g.vehicle_ts - EPOCH).dt.total_seconds().to_numpy()   # unit-safe (pandas may store us or ns)
        ax, ay, bx, by = x[:-1], y[:-1], x[1:], y[1:]
        dx, dy = bx - ax, by - ay
        L2 = dx * dx + dy * dy
        f = np.where(L2 > 0, np.clip(-(ax * dx + ay * dy) / np.where(L2 > 0, L2, 1), 0, 1), 0)
        px, py = ax + f * dx, ay + f * dy
        d = np.hypot(px, py)
        gap = t[1:] - t[:-1]
        if r.dist_mi < ORIGIN_MI:
            # Origin stop: the bus waits at the gate, so closest approach = when it pulled in.
            # Use the DEPARTURE instead: the moment the track last crosses MAX_PERP_M going away.
            near = np.hypot(x, y) <= MAX_PERP_M
            idx = np.where(near[:-1] & ~near[1:] & (gap <= MAX_PING_GAP_S))[0]
            if not len(idx):
                continue
            # the departure closest in time to the export's time (a bus may serve the gate twice)
            te = (r.arrival_est_ts - EPOCH).total_seconds()
            j = idx[np.argmin(np.abs(t[idx] - te))]
            r0, r1 = np.hypot(x[j], y[j]), np.hypot(x[j + 1], y[j + 1])
            frac = (MAX_PERP_M - r0) / (r1 - r0) if r1 > r0 else 0.0
            out.append((r.Index, t[j] + frac * gap[j], MAX_PERP_M, gap[j], "departure"))
            continue
        d = np.where(gap <= MAX_PING_GAP_S, d, np.inf)
        i = int(np.argmin(d))
        if not np.isfinite(d[i]) or d[i] > MAX_PERP_M:
            continue
        out.append((r.Index, t[i] + f[i] * gap[i], d[i], gap[i], "pass"))
    res = pd.DataFrame(out, columns=["idx", "gps_epoch", "perp_m", "ping_gap_s", "gps_method"]).set_index("idx")
    return ev.join(res, how="inner")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--export", action="append", default=None, help="export folder; repeat for several (default: all, combined)")
    ap.add_argument("--gtfs", default=newest(os.path.join(ROOT, "..", "njt-bus-api", "data", "static", "gtfs_*.zip")),
                    help="optional GTFS zip, only used to cross-check the trip-origin rule")
    ap.add_argument("--stops-per-trip", type=int, default=8, help="first N observed stops of each trip")
    ap.add_argument("--out", default=os.path.join(ROOT, "analysis", "gps_check"))
    a = ap.parse_args()
    exports = [os.path.abspath(e) for e in a.export] if a.export else find_exports(ROOT)
    print("exports:\n  " + "\n  ".join(exports))
    os.makedirs(a.out, exist_ok=True)
    con = connect_exports(exports)

    # ---- trip origin = first point of the trip's route shape (in the export's own lookup, so it covers
    #      every timetable version); scheduled departure = trips.start_time.
    runs = con.sql("""
        WITH s AS (SELECT shape_id, arg_min(shape_pt_lat, shape_pt_sequence) AS o_lat,
                          arg_min(shape_pt_lon, shape_pt_sequence) AS o_lon FROM shapes GROUP BY 1)
        SELECT DISTINCT t.service_date, t.trip_id, t.start_time, s.o_lat, s.o_lon
        FROM trips t JOIN s USING (shape_id) WHERE t.start_time IS NOT NULL""").df()
    runs["dep_min"] = runs.start_time.str.split(":").map(lambda p: int(p[0]) * 60 + int(p[1]))
    runs["hub"] = None
    for h, (_, la, lo) in HUBS.items():
        runs.loc[haversine_m(runs.o_lat, runs.o_lon, la, lo) <= HUB_RADIUS_M, "hub"] = h
    runs["period"] = np.select([runs.dep_min.between(360, 539), runs.dep_min.between(960, 1139)], ["AM", "PM"], None)
    leaving = runs.dropna(subset=["hub", "period"])[["service_date", "trip_id", "hub", "period"]]
    print(f"leaving rush-hour trip runs: {leaving.groupby(['hub', 'period']).size().to_dict()}")

    # ---- cross-check the shape-origin rule against a GTFS timetable's first stop, where both exist
    if a.gtfs and os.path.isfile(a.gtfs):
        z = zipfile.ZipFile(a.gtfs)
        stops = gtfs_csv(z, "stops.txt", dtype={"stop_id": str})
        st = gtfs_csv(z, "stop_times.txt", dtype={"trip_id": str, "stop_id": str}, usecols=["trip_id", "stop_id", "stop_sequence"])
        first = st.loc[st.groupby("trip_id").stop_sequence.idxmin()].merge(stops[["stop_id", "stop_lat", "stop_lon"]], on="stop_id")
        first["hub_gtfs"] = None
        for h, (_, la, lo) in HUBS.items():
            first.loc[haversine_m(first.stop_lat, first.stop_lon, la, lo) <= HUB_RADIUS_M, "hub_gtfs"] = h
        cmp_ = runs.drop_duplicates("trip_id").merge(first[["trip_id", "hub_gtfs"]], on="trip_id")
        either = cmp_[cmp_.hub.notna() | cmp_.hub_gtfs.notna()]
        agree = (either.hub.fillna("-") == either.hub_gtfs.fillna("-")).mean() if len(either) else float("nan")
        print(f"origin rule vs GTFS {os.path.basename(a.gtfs)}: {len(cmp_):,} trips in both; "
              f"hub classification agrees on {100 * agree:.1f}% of the {len(either):,} trips either rule puts at a hub")

    # ---- observed stops of those trips, and their GPS pings
    con.register("leaving", leaving)
    ev = con.sql(f"""
        SELECT a.service_date, a.trip_id, l.hub, l.period, a.route_id, a.stop_id, a.stop_name, a.stop_lat, a.stop_lon,
               a.stop_sequence, a.dist_mi, a.sched_ts, a.arrival_est_ts, a.last_pred_ts, a.gone_at, a.delay_est_s,
               row_number() OVER (PARTITION BY a.service_date, a.trip_id ORDER BY a.stop_sequence) AS obs_rank
        FROM arrivals a JOIN leaving l USING (service_date, trip_id)
        QUALIFY obs_rank <= {a.stops_per_trip}""").df()
    print(f"observed stop events (first {a.stops_per_trip} per trip): {len(ev):,} on {ev[['service_date','trip_id']].drop_duplicates().shape[0]:,} trip runs")
    pings = con.sql("""SELECT trip_id, vehicle_ts, lat, lon FROM vehicle_positions
                       WHERE trip_id IN (SELECT DISTINCT trip_id FROM leaving)""").df()
    print(f"GPS pings for those trips: {len(pings):,}")

    m = gps_pass_times(ev.reset_index(drop=True), pings)
    m["gps_ts"] = pd.to_datetime(m.gps_epoch, unit="s", utc=True)
    m["diff_s"] = (m.arrival_est_ts - m.gps_ts).dt.total_seconds()          # + = export time later than GPS
    m["gps_delay_s"] = (m.gps_ts - m.sched_ts).dt.total_seconds()
    m["late5_export"] = m.delay_est_s > 300
    m["late5_gps"] = m.gps_delay_s > 300
    m.drop(columns=["gps_epoch"]).to_csv(os.path.join(a.out, "matches.csv"), index=False)

    def summ(g):
        d = g.diff_s
        f = g[g.obs_rank == 1]
        return pd.Series({
            "stop_events": len(g),
            "trip_runs": g[["service_date", "trip_id"]].drop_duplicates().shape[0],
            "median_diff_s": round(d.median(), 0),
            "median_abs_diff_s": round(d.abs().median(), 0),
            "within_60s_pct": round(100 * (d.abs() <= 60).mean(), 1),
            "within_120s_pct": round(100 * (d.abs() <= 120).mean(), 1),
            "within_300s_pct": round(100 * (d.abs() <= 300).mean(), 1),
            "first_stop_events": len(f),
            "first_stop_median_mi": round(float(f.dist_mi.median()), 2),
            "late5_agree_pct_first_stop": round(100 * (f.late5_export == f.late5_gps).mean(), 1),
        })

    s = m.groupby(["hub", "period"]).apply(summ, include_groups=False).reset_index()
    s.to_csv(os.path.join(a.out, "summary.csv"), index=False)
    matched = len(m) / max(1, len(ev))
    pd.set_option("display.width", 200)
    print(f"\nmatched to GPS: {len(m):,} of {len(ev):,} stop events ({100*matched:.0f}%)\n")
    print(s.to_string(index=False))
    print("\nfirst-stop disagreements on '>5 min late' (export vs GPS):")
    f = m[(m.obs_rank == 1) & (m.late5_export != m.late5_gps)].copy()
    if len(f):
        f["kind"] = np.where(f.late5_export, "export late, GPS not", "GPS late, export not")
        f["min_from_cutoff"] = (f.delay_est_s - 300).abs() / 60
        print(f.groupby(["hub", "period", "kind"]).agg(n=("trip_id", "size"),
              median_min_from_cutoff=("min_from_cutoff", "median")).round(2).to_string())

    # ---- does the measure survive? carried share with export vs GPS first-stop times
    # Carried share = of trip runs that END more than 5 min late (last observed stop, export time),
    # the share already more than 5 min late at the first observed stop.
    end = con.sql("""SELECT service_date, trip_id, arg_max(delay_est_s, stop_sequence) AS end_delay_s
                     FROM arrivals WHERE trip_id IN (SELECT trip_id FROM leaving) GROUP BY ALL""").df()
    fs = m[m.obs_rank == 1].merge(end, on=["service_date", "trip_id"])
    late_end = fs[fs.end_delay_s > 300]
    share = late_end.groupby(["hub", "period"]).agg(
        late_trips=("trip_id", "size"),
        carried_pct_export=("late5_export", lambda s: round(100 * s.mean(), 1)),
        carried_pct_gps=("late5_gps", lambda s: round(100 * s.mean(), 1))).reset_index()
    # Same share over ALL late trip runs (not only those whose first stop matched GPS), export times only.
    allf = ev[ev.obs_rank == 1].merge(end, on=["service_date", "trip_id"])
    allf = allf[allf.end_delay_s > 300]
    alls = allf.groupby(["hub", "period"]).agg(late_trips_all=("trip_id", "size"),
           carried_pct_export_all=("delay_est_s", lambda s: round(100 * (s > 300).mean(), 1))).reset_index()
    share = share.merge(alls, on=["hub", "period"])
    share["label_export"] = np.where(share.carried_pct_export > 50, "carried", "built up")
    share["label_gps"] = np.where(share.carried_pct_gps > 50, "carried", "built up")
    share.to_csv(os.path.join(a.out, "carried_share.csv"), index=False)
    print("\ncarried share among trips that end >5 min late (first observed stop, matched to GPS):")
    print(share.to_string(index=False))

    # ---- by week: did the feed change? (origin stops observed, timing agreement, carried share)
    fs["week"] = pd.to_datetime(fs.service_date).dt.to_period("W-SUN").dt.start_time.dt.strftime("%b %d")
    allf["week"] = pd.to_datetime(allf.service_date).dt.to_period("W-SUN").dt.start_time.dt.strftime("%b %d")
    wk = fs.groupby(["hub", "period", "week"], sort=False).agg(
        first_stops=("trip_id", "size"),
        origin_observed_pct=("dist_mi", lambda s: round(100 * (s < ORIGIN_MI).mean(), 1)),
        first_stop_median_mi=("dist_mi", lambda s: round(float(s.median()), 2)),
        median_diff_s=("diff_s", lambda s: round(s.median(), 0)),
        within_120s_pct=("diff_s", lambda s: round(100 * (s.abs() <= 120).mean(), 1)))
    wk2 = late_end.assign(week=pd.to_datetime(late_end.service_date).dt.to_period("W-SUN").dt.start_time.dt.strftime("%b %d")) \
        .groupby(["hub", "period", "week"], sort=False).agg(
            late_trips=("trip_id", "size"),
            carried_pct_export=("late5_export", lambda s: round(100 * s.mean(), 1)),
            carried_pct_gps=("late5_gps", lambda s: round(100 * s.mean(), 1)))
    wk = wk.join(wk2).reset_index().sort_values(["hub", "period"], kind="stable")
    wk.to_csv(os.path.join(a.out, "weekly.csv"), index=False)
    print("\nby week (first observed stop of each leaving trip run):")
    print(wk.to_string(index=False))
    print(f"\nwritten: {a.out}")


if __name__ == "__main__":
    main()
