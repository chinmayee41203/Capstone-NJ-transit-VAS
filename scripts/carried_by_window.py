"""Carried share at the five hubs, and how much NJ Transit's Nov 19 feed change moves it.

Before Thu Nov 19 the feed never listed a trip's terminal stop, so "late at the first observed stop"
was measured at the next stop down the road (for Port Authority, across the Lincoln Tunnel). From Fri
Nov 20 the terminal stop itself is listed, so lateness is measured at the gate.

Leaving trip  = a trip run that STARTS at the hub (its route shape begins within 300 m of the terminal).
Rush          = scheduled departure 6:00-8:59 (AM) or 16:00-18:59 (PM).
Carried share = of leaving rush-hour trip runs that end more than 5 min late, the share already more
                than 5 min late at the first observed stop. Above 50% = carried, below = built up.

    .venv/Scripts/python.exe scripts/carried_by_window.py

Writes analysis/hubs/carried_by_window.csv (detail by window) and carried_summary.csv (all / before / after,
and after split into weekdays and weekends).
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import exports  # noqa: E402

HUBS = {"Port Authority": (40.7569, -73.9906), "Journal Square": (40.7331, -74.0629),
        "Hoboken": (40.7350, -74.0275), "Newark Penn": (40.7347, -74.1644), "Secaucus": (40.7612, -74.0758)}
OUTDIR = os.path.join(exports.ROOT, "analysis", "hubs")
os.makedirs(OUTDIR, exist_ok=True)

con = exports.connect(exports.find_exports())
hub_case = " ".join(
    f"WHEN 6371000*2*asin(sqrt(pow(sin(radians(o_lat-({la}))/2),2)+cos(radians(({la})))*cos(radians(o_lat))"
    f"*pow(sin(radians(o_lon-({lo}))/2),2))) <= 300 THEN '{h}'" for h, (la, lo) in HUBS.items())
con.execute(f"""
CREATE TEMP TABLE trip AS
WITH s AS (SELECT shape_id, arg_min(shape_pt_lat, shape_pt_sequence) AS o_lat,
                  arg_min(shape_pt_lon, shape_pt_sequence) AS o_lon FROM shapes GROUP BY 1),
runs AS (
  SELECT DISTINCT t.service_date, t.trip_id, CASE {hub_case} END AS hub,
         CAST(split_part(t.start_time, ':', 1) AS INT) * 60 + CAST(split_part(t.start_time, ':', 2) AS INT) AS dep_min
  FROM trips t JOIN s USING (shape_id) WHERE t.start_time IS NOT NULL),
leaving AS (
  SELECT *, CASE WHEN dep_min BETWEEN 360 AND 539 THEN 'AM' WHEN dep_min BETWEEN 960 AND 1139 THEN 'PM' END AS period
  FROM runs WHERE hub IS NOT NULL)
SELECT a.service_date, a.trip_id, l.hub, l.period,
       dayofweek(a.service_date) IN (0, 6) AS weekend,
       arg_min(a.delay_est_s, a.stop_sequence) AS first_delay_s,
       arg_min(a.dist_mi, a.stop_sequence)     AS first_mi,
       arg_max(a.delay_est_s, a.stop_sequence) AS end_delay_s
FROM arrivals a JOIN leaving l USING (service_date, trip_id)
WHERE l.period IS NOT NULL AND a.service_date >= DATE '2026-11-06'
GROUP BY ALL""")

detail = con.sql("""
SELECT hub, period,
       CASE WHEN service_date <= DATE '2026-11-18' THEN '1 before (Nov 6-18)'
            WHEN service_date = DATE '2026-11-19' THEN '2 change day (Nov 19)'
            WHEN service_date <= DATE '2026-11-25' THEN '3 after, pre-holiday (Nov 20-25)'
            WHEN service_date <= DATE '2026-11-29' THEN '4 Thanksgiving + weekend (Nov 26-29)'
            WHEN service_date <= DATE '2026-12-06' THEN '5 Nov 30-Dec 6'
            ELSE '6 Dec 7-13' END AS time_window,
       count(*) FILTER (WHERE end_delay_s > 300) AS late_trips,
       round(100 * avg((first_delay_s > 300)::int) FILTER (WHERE end_delay_s > 300), 1) AS carried_pct,
       round(100 * avg((first_mi < 0.05)::int), 1) AS terminal_seen_pct,
       round(CAST(median(first_mi) AS DOUBLE), 2) AS first_stop_median_mi
FROM trip GROUP BY ALL ORDER BY hub, period, time_window""").df()
detail.to_csv(os.path.join(OUTDIR, "carried_by_window.csv"), index=False)

summary = con.sql("""
WITH w AS (
  SELECT *, CASE WHEN service_date <= DATE '2026-11-18' THEN 'before'
                 WHEN service_date >= DATE '2026-11-20' THEN 'after' END AS win FROM trip)
SELECT hub, period,
       count(*) FILTER (WHERE end_delay_s > 300) AS late_all,
       round(100 * avg((first_delay_s > 300)::int) FILTER (WHERE end_delay_s > 300), 1) AS carried_all,
       count(*) FILTER (WHERE end_delay_s > 300 AND win = 'before') AS late_before,
       round(100 * avg((first_delay_s > 300)::int) FILTER (WHERE end_delay_s > 300 AND win = 'before'), 1) AS carried_before,
       count(*) FILTER (WHERE end_delay_s > 300 AND win = 'after') AS late_after,
       round(100 * avg((first_delay_s > 300)::int) FILTER (WHERE end_delay_s > 300 AND win = 'after'), 1) AS carried_after,
       round(CAST(median(first_mi) FILTER (WHERE win = 'before') AS DOUBLE), 2) AS first_stop_mi_before,
       -- after the change, weekdays and weekends separately (the proposal said to split them if they disagree)
       count(*) FILTER (WHERE end_delay_s > 300 AND win = 'after' AND NOT weekend) AS late_after_weekday,
       round(100 * avg((first_delay_s > 300)::int) FILTER (WHERE end_delay_s > 300 AND win = 'after' AND NOT weekend), 1) AS carried_after_weekday,
       count(*) FILTER (WHERE end_delay_s > 300 AND win = 'after' AND weekend) AS late_after_weekend,
       round(100 * avg((first_delay_s > 300)::int) FILTER (WHERE end_delay_s > 300 AND win = 'after' AND weekend), 1) AS carried_after_weekend
FROM w GROUP BY ALL ORDER BY period DESC, carried_all DESC""").df()
summary["change_pts"] = (summary.carried_after - summary.carried_before).round(1)
summary.to_csv(os.path.join(OUTDIR, "carried_summary.csv"), index=False)
print(summary.to_string(index=False))

# ---- First stop vs end of trip (from Nov 20, at the gate): delay distributions and the 2x2 behind the share.
BINS = [(-999, -1, "early"), (-1, 2, "−1 to 2"), (2, 5, "2–5"), (5, 10, "5–10"), (10, 15, "10–15"),
        (15, 20, "15–20"), (20, 30, "20–30"), (30, 999, "30+")]
bin_case = "CASE " + " ".join(f"WHEN m >= {lo} AND m < {hi} THEN {i}" for i, (lo, hi, _) in enumerate(BINS)) + " END"
dist = con.sql(f"""
WITH x AS (SELECT hub, period, weekend, 'gate' AS stop_at, first_delay_s / 60.0 AS m FROM trip WHERE service_date >= DATE '2026-11-20'
           UNION ALL
           SELECT hub, period, weekend, 'end', end_delay_s / 60.0 FROM trip WHERE service_date >= DATE '2026-11-20')
SELECT hub, period, weekend, stop_at, {bin_case} AS bin, count(*) AS n FROM x GROUP BY ALL ORDER BY ALL""").df()
grid = con.sql("""
SELECT hub, period, weekend, first_delay_s > 300 AS late_gate, end_delay_s > 300 AS late_end, count(*) AS n
FROM trip WHERE service_date >= DATE '2026-11-20' GROUP BY ALL ORDER BY ALL""").df()

# ---- Control: Jersey City Heights, a busy stretch with no terminal (a bus can't be "reset" there).
# Buses passing through: observed stops before entering the area and after leaving it, at least 0.5 mi inside.
# Same rush hours (by scheduled time at the first stop inside) and the same window, from Nov 20.
JCH = (40.737, 40.757, -74.058, -74.036)  # lat min/max, lon min/max: Kennedy Blvd to the Palisades, Hoboken Ave to Union City
con.execute(f"""
CREATE TEMP TABLE jch AS
WITH a AS (
  SELECT service_date, trip_id, route_id, stop_sequence AS seq, delay_est_s AS d, sched_ts, dist_mi,
         stop_lat BETWEEN {JCH[0]} AND {JCH[1]} AND stop_lon BETWEEN {JCH[2]} AND {JCH[3]} AS inside
  FROM arrivals WHERE service_date >= DATE '2026-11-20' AND delay_est_s IS NOT NULL),
t AS (
  SELECT service_date, trip_id, any_value(route_id) AS route_id,
         min(seq) FILTER (WHERE inside) AS in_first, max(seq) FILTER (WHERE inside) AS in_last,
         min(seq) AS all_first, max(seq) AS all_last,
         arg_min(d, seq) FILTER (WHERE inside) AS enter_s, arg_max(d, seq) FILTER (WHERE inside) AS exit_s,
         arg_max(d, seq) AS end_s,
         arg_min(sched_ts, seq) FILTER (WHERE inside) AS enter_ts,
         arg_max(dist_mi, seq) FILTER (WHERE inside) - arg_min(dist_mi, seq) FILTER (WHERE inside) AS inside_mi
  FROM a GROUP BY 1, 2)
SELECT *, CASE WHEN hour(timezone('America/New_York', enter_ts)) BETWEEN 6 AND 8 THEN 'AM'
               WHEN hour(timezone('America/New_York', enter_ts)) BETWEEN 16 AND 18 THEN 'PM' END AS period,
       dayofweek(service_date) IN (0, 6) AS weekend
FROM t WHERE in_first IS NOT NULL AND all_first < in_first AND all_last > in_last AND inside_mi >= 0.5""")
jch = con.sql("""
SELECT period, weekend, count(*) AS trips, count(DISTINCT route_id) AS routes,
       round(median(inside_mi), 2) AS median_inside_mi,
       round(median(enter_s) / 60, 1) AS median_late_entering_min,
       round(median(exit_s) / 60, 1) AS median_late_leaving_min,
       count(*) FILTER (WHERE enter_s > 300) AS late_entering,
       round(100 * avg((exit_s > 300)::int) FILTER (WHERE enter_s > 300), 1) AS still_late_leaving_pct,
       count(*) FILTER (WHERE exit_s > 300) AS late_leaving,
       round(100 * avg((enter_s > 300)::int) FILTER (WHERE exit_s > 300), 1) AS carried_in_pct
FROM jch WHERE period IS NOT NULL GROUP BY ALL ORDER BY period DESC, weekend""").df()
print("\nJersey City Heights (pass-through control):\n", jch.to_string(index=False))

# ---- JSON for the web app's Hubs page
import json  # noqa: E402

span = con.sql("""SELECT min(service_date)::VARCHAR, max(service_date)::VARCHAR FROM trip""").fetchall()[0]
web = os.path.join(exports.ROOT, "web", "public", "data")
os.makedirs(web, exist_ok=True)
payload = {
    "built": __import__("datetime").date.today().isoformat(),
    "data_from": span[0], "data_to": span[1],
    "feed_change": {"last_before": "2026-11-18", "change_day": "2026-11-19", "first_after": "2026-11-20"},
    "hubs": list(HUBS),
    "summary": json.loads(summary.to_json(orient="records")),
    "windows": json.loads(detail.to_json(orient="records")),
    "dist_bins": [b[2] for b in BINS],
    "dist": json.loads(dist.to_json(orient="records")),
    "grid": json.loads(grid.to_json(orient="records")),
    "jch": {"box": JCH, "rows": json.loads(jch.to_json(orient="records"))},
}
with open(os.path.join(web, "hubs.json"), "w", encoding="utf-8") as f:
    json.dump(payload, f, separators=(",", ":"))
print(f"\nwritten: {OUTDIR} and {web}/hubs.json")
