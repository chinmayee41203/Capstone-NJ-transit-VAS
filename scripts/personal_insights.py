"""Insights for the personal-use routes (87, 119, 126, 85, 88 incl. 88C, 2): crowding and how delays are handled.

    .venv/Scripts/python.exe scripts/personal_insights.py

Writes analysis/personal/*.csv. Definitions:
  crowding   share of GPS pings where the bus reported occupancy FULL (NJ Transit only sends
             FULL / FEW_SEATS_AVAILABLE, so this is "how often the bus was full", not a passenger count)
  recovery   delay at the first observed stop vs the last observed stop of the same trip run
  knock-on   for consecutive trips run by the same bus (same block_id, same day): did a late finish
             make the next trip start late, and how much layover was scheduled in between
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import exports  # noqa: E402

ROUTES = ["87", "119", "126", "85", "88", "2"]
OUT = os.path.join(exports.ROOT, "analysis", "personal")
os.makedirs(OUT, exist_ok=True)
R = ",".join(f"'{r}'" for r in ROUTES)

con = exports.connect(exports.find_exports())
pd_opts = dict(index=False)


def show(title, sql, name):
    df = con.sql(sql).df()
    df.to_csv(os.path.join(OUT, f"{name}.csv"), index=False)
    print(f"\n== {title}\n{df.to_string(**pd_opts)}")
    return df


# ---------------------------------------------------------------- crowding
show("Crowding by route: share of GPS pings reporting FULL (weekdays)", f"""
SELECT route_id, count(*) AS pings, round(100 * avg((occupancy = 'FULL')::int), 2) AS full_pct
FROM vehicle_positions
WHERE route_id IN ({R}) AND dayofweek(timezone('America/New_York', vehicle_ts)) BETWEEN 1 AND 5
GROUP BY 1 ORDER BY full_pct DESC""", "crowding_by_route")

show("Most crowded hours per route (weekdays, top 3 hours by FULL share)", f"""
WITH h AS (
  SELECT route_id, hour(timezone('America/New_York', vehicle_ts)) AS hour, count(*) AS pings,
         100 * avg((occupancy = 'FULL')::int) AS full_pct
  FROM vehicle_positions
  WHERE route_id IN ({R}) AND dayofweek(timezone('America/New_York', vehicle_ts)) BETWEEN 1 AND 5
  GROUP BY 1, 2 HAVING count(*) >= 500)
SELECT route_id, hour, pings, round(full_pct, 1) AS full_pct,
       rank() OVER (PARTITION BY route_id ORDER BY full_pct DESC) AS rnk
FROM h QUALIFY rnk <= 3 ORDER BY route_id, rnk""", "crowding_top_hours")

show("Crowding by direction at the busiest hour of each route (weekdays)", f"""
WITH v AS (
  SELECT p.route_id, t.headsign, hour(timezone('America/New_York', p.vehicle_ts)) AS hour, p.occupancy
  FROM vehicle_positions p
  JOIN (SELECT DISTINCT trip_id, headsign FROM trips) t USING (trip_id)
  WHERE p.route_id IN ({R}) AND dayofweek(timezone('America/New_York', p.vehicle_ts)) BETWEEN 1 AND 5),
d AS (SELECT route_id, headsign, count(*) AS pings, round(100 * avg((occupancy = 'FULL')::int), 1) AS full_pct
      FROM v WHERE hour IN (7, 8, 17, 18) GROUP BY 1, 2 HAVING count(*) >= 300)
SELECT * FROM d QUALIFY row_number() OVER (PARTITION BY route_id ORDER BY full_pct DESC) <= 2
ORDER BY route_id, full_pct DESC""", "crowding_by_direction_rush")

# ---------------------------------------------------------------- delay handling
con.execute(f"""
CREATE TEMP TABLE run AS
SELECT a.service_date, a.trip_id, a.route_id,
       any_value(t.block_id) AS block_id, any_value(t.start_time) AS start_time,
       arg_min(a.delay_est_s, a.stop_sequence) AS first_delay_s,
       arg_max(a.delay_est_s, a.stop_sequence) AS end_delay_s,
       arg_min(a.dist_mi, a.stop_sequence) AS first_mi,
       arg_max(a.sched_ts, a.stop_sequence) AS end_sched_ts,
       arg_min(a.sched_ts, a.stop_sequence) AS first_sched_ts,
       count(*) AS stops
FROM arrivals a JOIN trips t USING (service_date, trip_id)
WHERE a.route_id IN ({R}) AND a.service_date >= DATE '2026-11-06'
GROUP BY 1, 2, 3 HAVING count(*) >= 5""")

show("Recovery along the route: trips that START more than 5 min late - where do they end?", """
SELECT route_id, count(*) AS late_starts,
       round(100 * avg((end_delay_s <= 300)::int), 1)                      AS ended_on_time_pct,
       round(100 * avg((end_delay_s < first_delay_s - 120)::int), 1)       AS recovered_2min_plus_pct,
       round(100 * avg((abs(end_delay_s - first_delay_s) <= 120)::int), 1) AS held_steady_pct,
       round(100 * avg((end_delay_s > first_delay_s + 120)::int), 1)       AS got_worse_pct,
       round(median(first_delay_s) / 60, 1) AS median_start_min, round(median(end_delay_s) / 60, 1) AS median_end_min
FROM run WHERE first_delay_s > 300 GROUP BY 1 ORDER BY 1""", "recovery_late_starts")

show("All trips: does delay grow or shrink between first and last stop?", """
SELECT route_id, count(*) AS trips,
       round(median((end_delay_s - first_delay_s) / 60.0), 1) AS median_change_min,
       round(100 * avg((end_delay_s < first_delay_s - 120)::int), 1) AS recovered_pct,
       round(100 * avg((end_delay_s > first_delay_s + 120)::int), 1) AS worsened_pct,
       round(100 * avg((first_delay_s < -60)::int), 1) AS left_early_pct
FROM run GROUP BY 1 ORDER BY 1""", "delay_change_all")

show("Knock-on: same bus, next trip. Does a late finish make the next trip start late?", """
WITH seq AS (
  SELECT *, lead(trip_id) OVER w AS next_trip, lead(first_delay_s) OVER w AS next_first_delay_s,
         lead(first_sched_ts) OVER w AS next_first_sched_ts, lead(first_mi) OVER w AS next_first_mi
  FROM run WHERE block_id IS NOT NULL
  WINDOW w AS (PARTITION BY service_date, block_id ORDER BY first_sched_ts)),
pairs AS (
  SELECT route_id, end_delay_s, next_first_delay_s,
         (epoch(next_first_sched_ts) - epoch(end_sched_ts)) / 60 AS layover_min
  FROM seq WHERE next_trip IS NOT NULL AND next_first_mi < 0.05      -- next trip observed at its origin
    AND epoch(next_first_sched_ts) - epoch(end_sched_ts) BETWEEN 0 AND 7200)
SELECT route_id, count(*) AS pairs,
       round(median(layover_min), 0) AS median_layover_min,
       round(100 * avg((next_first_delay_s > 300)::int) FILTER (WHERE end_delay_s > 600), 1) AS next_late_if_ended_10plus_late_pct,
       round(100 * avg((next_first_delay_s > 300)::int) FILTER (WHERE end_delay_s <= 300), 1) AS next_late_if_ended_on_time_pct,
       round(median(next_first_delay_s / 60.0) FILTER (WHERE end_delay_s > 600), 1) AS next_start_min_if_ended_10plus_late,
       round(median((end_delay_s / 60.0) - layover_min) FILTER (WHERE end_delay_s > 600), 1) AS lateness_minus_layover_min
FROM pairs GROUP BY 1 ORDER BY 1""", "knock_on")

show("Cancellations announced for these routes (from alerts)", f"""
SELECT r AS route_id, count(*) AS alerts_mentioning_cancel
FROM (SELECT unnest(route_ids) AS r, description FROM alerts)
WHERE r IN ({R}) AND regexp_matches(description, '(will not|did not) operate|cancel', 'i')
GROUP BY 1 ORDER BY 2 DESC""", "cancellations")
print(f"\nwritten: {OUT}")
