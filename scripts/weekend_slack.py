"""Why are weekend buses at Port Authority more often late at the gate? Test: less slack between trips.

For every rush-hour trip run that starts at Port Authority (same rules as carried_by_window.py, from Fri
Nov 20 when the gate is in the feed), find the trip the same bus ran just before it: the previous trip in
the same block (NJ Transit's id for one bus's day) on the same service date. If that trip ended at Port
Authority, we know:

    layover   = scheduled departure of this trip - scheduled arrival of the inbound trip (minutes)
    inbound   = how late the inbound trip reached Port Authority (minutes)
    no slack  = the inbound trip reached Port Authority after this trip was due to leave

The idea (from the Hubs page) is that weekend buses have less slack, so a late inbound bus starts its
next trip late. If it holds, weekends should show shorter layovers and/or more "no slack" turns, and once
we compare turns with the same slack the weekday/weekend gap in carried share should mostly close.

    .venv/Scripts/python.exe scripts/weekend_slack.py

Writes analysis/hubs/weekend_slack.csv and weekend_slack.md, and web/public/data/hub_slack.json.
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import exports  # noqa: E402

PABT = (40.7569, -73.9906)
OUTDIR = os.path.join(exports.ROOT, "analysis", "hubs")
WEB = os.path.join(exports.ROOT, "web", "public", "data")
HOLIDAYS = "DATE '2026-11-26', DATE '2026-11-27'"


def dist(lat, lon):
    la, lo = PABT
    return (f"6371000*2*asin(sqrt(pow(sin(radians({lat}-({la}))/2),2)+cos(radians(({la})))*cos(radians({lat}))"
            f"*pow(sin(radians({lon}-({lo}))/2),2)))")


con = exports.connect(exports.find_exports())

con.execute(f"""
CREATE TEMP TABLE shp AS
SELECT shape_id, {dist('arg_min(shape_pt_lat, shape_pt_sequence)', 'arg_min(shape_pt_lon, shape_pt_sequence)')} <= 300 AS starts_pabt,
       {dist('arg_max(shape_pt_lat, shape_pt_sequence)', 'arg_max(shape_pt_lon, shape_pt_sequence)')} <= 300 AS ends_pabt
FROM shapes GROUP BY 1""")

# One row per trip run with its block; start minute for ordering within the block.
con.execute(f"""
CREATE TEMP TABLE runs AS
SELECT DISTINCT t.service_date, t.trip_id, t.block_id, s.starts_pabt, s.ends_pabt,
       CAST(split_part(t.start_time, ':', 1) AS INT) * 60 + CAST(split_part(t.start_time, ':', 2) AS INT) AS dep_min
FROM trips t JOIN shp s USING (shape_id)
WHERE t.start_time IS NOT NULL AND t.block_id IS NOT NULL
  AND t.service_date >= DATE '2026-11-20' AND t.service_date NOT IN ({HOLIDAYS})""")

con.execute("""
CREATE TEMP TABLE leaving AS
SELECT *, CASE WHEN dep_min BETWEEN 360 AND 539 THEN 'AM' WHEN dep_min BETWEEN 960 AND 1139 THEN 'PM' END AS period,
       dayofweek(service_date) IN (0, 6) AS weekend
FROM runs WHERE starts_pabt""")
con.execute("DELETE FROM leaving WHERE period IS NULL")

# The bus's previous trip that day.
con.execute("""
CREATE TEMP TABLE pairs AS
SELECT l.service_date, l.trip_id, l.period, l.weekend, l.dep_min,
       arg_max(p.trip_id, p.dep_min) AS prev_trip, arg_max(p.ends_pabt, p.dep_min) AS prev_ends_pabt
FROM leaving l LEFT JOIN runs p ON p.service_date = l.service_date AND p.block_id = l.block_id AND p.dep_min < l.dep_min
GROUP BY ALL""")
con.execute("""ALTER TABLE pairs ADD COLUMN bus_from VARCHAR;
UPDATE pairs SET bus_from = CASE WHEN prev_trip IS NULL THEN 'first trip of the bus''s day'
                                 WHEN prev_ends_pabt THEN 'just arrived on an inbound trip'
                                 ELSE 'previous trip ended elsewhere' END""")

# Observed stops for both trips of each pair (final stops of vanished trips included, as in build_hub_mode.py).
con.execute("""
CREATE TEMP TABLE ev AS
SELECT e.service_date, e.trip_id, e.stop_sequence AS seq, e.sched_ts,
       coalesce(e.delay_est_s, epoch(e.last_pred_ts - e.sched_ts)) AS delay_s
FROM stop_events e
WHERE e.service_date >= DATE '2026-11-20' AND e.delay_valid
  AND ((e.gone_reason = 'stop_dropped' AND e.delay_est_s IS NOT NULL)
    OR (e.gone_reason = 'trip_dropped' AND epoch(e.gone_at - e.last_pred_ts) BETWEEN 180 AND 600))
  AND (e.service_date, e.trip_id) IN (SELECT service_date, trip_id FROM pairs
                                      UNION SELECT service_date, prev_trip FROM pairs WHERE prev_trip IS NOT NULL)""")
con.execute("DELETE FROM ev WHERE delay_s NOT BETWEEN -1800 AND 7200")
con.execute("""
CREATE TEMP TABLE tr AS
SELECT service_date, trip_id,
       arg_min(sched_ts, seq) AS first_sched, arg_min(delay_s, seq) AS first_delay_s,
       arg_max(sched_ts, seq) AS last_sched,  arg_max(delay_s, seq) AS end_delay_s,
       min(seq) AS first_seq
FROM ev GROUP BY 1, 2""")

con.execute("""
CREATE TEMP TABLE turns AS
SELECT p.period, p.weekend, p.service_date, p.trip_id,
       epoch(t.first_sched - i.last_sched) / 60 AS layover_min,
       i.end_delay_s / 60 AS inbound_min,
       t.first_delay_s / 60 AS gate_min, t.end_delay_s / 60 AS end_min
FROM pairs p
JOIN tr t ON t.service_date = p.service_date AND t.trip_id = p.trip_id
JOIN tr i ON i.service_date = p.service_date AND i.trip_id = p.prev_trip
WHERE p.prev_ends_pabt AND t.first_seq <= 2""")
con.execute("DELETE FROM turns WHERE layover_min NOT BETWEEN 0 AND 180")
con.execute("""ALTER TABLE turns ADD COLUMN slack VARCHAR;
UPDATE turns SET slack = CASE WHEN inbound_min > layover_min THEN 'no slack (inbound arrived after departure time)'
                              WHEN inbound_min > layover_min - 5 THEN 'under 5 min left'
                              ELSE '5+ min left' END""")

# Where the bus came from, for every leaving run we can measure at the gate.
coverage = con.sql("""
SELECT p.period, CASE WHEN p.weekend THEN 'weekend' ELSE 'weekday' END AS days, p.bus_from,
       count(*) AS runs,
       count(*) FILTER (WHERE t.end_delay_s > 300) AS late_trips,
       round(100 * avg((t.first_delay_s > 300)::int) FILTER (WHERE t.end_delay_s > 300), 1) AS carried_pct
FROM pairs p JOIN tr t USING (service_date, trip_id) WHERE t.first_seq <= 2
GROUP BY ALL ORDER BY 1 DESC, 3, 2""").df()
for (per, d), g in coverage.groupby(["period", "days"]):
    coverage.loc[g.index, "share_of_runs_pct"] = (100 * g.runs / g.runs.sum()).round(1)

by_day = con.sql("""
SELECT period, CASE WHEN weekend THEN 'weekend' ELSE 'weekday' END AS days, count(*) AS turns,
       round(median(layover_min), 1) AS median_layover_min,
       round(median(inbound_min), 1) AS median_inbound_late_min,
       round(100 * avg((inbound_min > layover_min)::int), 1) AS no_slack_pct,
       round(100 * avg((gate_min > 5)::int), 1) AS late_at_gate_pct,
       count(*) FILTER (WHERE inbound_min > 5) AS arrived_late,
       round(100 * avg((gate_min > 5)::int) FILTER (WHERE inbound_min > 5), 1) AS arrived_late_left_late_pct,
       count(*) FILTER (WHERE end_min > 5) AS late_trips,
       round(100 * avg((gate_min > 5)::int) FILTER (WHERE end_min > 5), 1) AS carried_pct
FROM turns GROUP BY ALL ORDER BY 1 DESC, 2""").df()

by_slack = con.sql("""
SELECT period, CASE WHEN weekend THEN 'weekend' ELSE 'weekday' END AS days, slack, count(*) AS turns,
       count(*) FILTER (WHERE end_min > 5) AS late_trips,
       round(100 * avg((gate_min > 5)::int) FILTER (WHERE end_min > 5), 1) AS carried_pct
FROM turns GROUP BY ALL ORDER BY 1 DESC, 3, 2""").df()

# Carried share if weekend turns had the weekday mix of slack (direct standardisation).
std = []
for period in ("PM", "AM"):
    b = by_slack[by_slack.period == period]
    wd = b[b.days == "weekday"].set_index("slack")
    we = b[b.days == "weekend"].set_index("slack")
    w_mix = wd.late_trips / wd.late_trips.sum()
    common = w_mix.index.intersection(we.index)
    adj = float((we.loc[common, "carried_pct"] * w_mix[common]).sum() / w_mix[common].sum())
    actual_we = float(by_day[(by_day.period == period) & (by_day.days == "weekend")].carried_pct.iloc[0])
    actual_wd = float(by_day[(by_day.period == period) & (by_day.days == "weekday")].carried_pct.iloc[0])
    std.append({"period": period, "weekday": actual_wd, "weekend": actual_we,
                "weekend_with_weekday_slack": round(adj, 1)})

print(coverage.to_string(index=False), "\n")
print(by_day.to_string(index=False), "\n")
print(by_slack.to_string(index=False), "\n")
print(std)

os.makedirs(OUTDIR, exist_ok=True)
by_slack.to_csv(os.path.join(OUTDIR, "weekend_slack.csv"), index=False)
span = con.sql("SELECT min(service_date)::VARCHAR, max(service_date)::VARCHAR FROM turns").fetchall()[0]
with open(os.path.join(WEB, "hub_slack.json"), "w", encoding="utf-8") as f:
    json.dump({"data_from": span[0], "data_to": span[1],
               "coverage": json.loads(coverage.to_json(orient="records")),
               "by_day": json.loads(by_day.to_json(orient="records")),
               "by_slack": json.loads(by_slack.to_json(orient="records")),
               "standardised": std}, f, separators=(",", ":"))
print("written", os.path.join(WEB, "hub_slack.json"))
