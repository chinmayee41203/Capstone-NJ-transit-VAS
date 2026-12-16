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
}
with open(os.path.join(web, "hubs.json"), "w", encoding="utf-8") as f:
    json.dump(payload, f, separators=(",", ":"))
print(f"\nwritten: {OUTDIR} and {web}/hubs.json")
