"""Data for the "Independent Analysis" page: routes 87, 119, 126, 85, 88 (88C as its own slice) and 2.

    .venv/Scripts/python.exe scripts/build_personal.py

Writes web/public/data/personal.json. Every number comes from the merged collector exports
(scripts/exports.py); fares come from reference/fares_2026-07-01.json (NJ Transit's published fares).

Definitions
  rush hours        weekday 6-9 AM and 4-7 PM (scheduled time)
  on time           1 min early to 5 min late (same as the rest of the app)
  crowding          share of GPS pings where the bus reported FULL (NJ Transit only sends FULL / not full)
  timetable         scheduled first-stop departures seen in the most recent full week (Sun Dec 6 - Sat Dec 12),
                    so cancelled trips on one day are filled in by the others
  last changed      the "Issued" date printed on NJ Transit's official timetable for the route
  vanished trip     a trip that stopped reporting with 5+ stops still ahead after reporting at least 3 stops:
                    a breakdown, a mid-route cancellation, or lost tracking (the data can't tell which)
  wait for next bus time from when the vanished bus was due at its next stop to the next bus of the same
                    route and direction actually arriving there
  causes            keywords in NJ Transit's own alerts for the route; shown only when reported
"""
import datetime as dt
import json
import os
import sys

import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import exports  # noqa: E402

ROOT = exports.ROOT
OUT = os.path.join(ROOT, "web", "public", "data", "personal.json")
FARES = os.path.join(ROOT, "reference", "fares_2026-07-01.json")
ORDER = ["87", "119", "126", "85", "88", "88C", "2"]
HUBS = {"Journal Square": (40.7331, -74.0629), "Hoboken Terminal": (40.7350, -74.0275),
        "Port Authority": (40.7569, -73.9906), "Secaucus Junction": (40.7612, -74.0758),
        "Newark Penn": (40.7347, -74.1644)}
TT_DAYS = ["2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12"]
# Left out of per-day averages: Thanksgiving + Black Friday (holiday schedule) and days collection only partly covered.
SKIP_DAYS = ["2026-11-26", "2026-11-27", "2026-11-30", "2026-12-13"]
SKIP_SQL = ", ".join(f"DATE '{d}'" for d in SKIP_DAYS)
CAUSES = [  # (label, regex) checked in order; first match wins. Whole words only ("ice" must not match "service").
    ("Operator (driver) availability", r"\boperator availability\b"),
    ("Equipment / mechanical", r"\bequipment\b|\bmechanical\b|\bdisabled bus\b|\bbus breakdown\b"),
    ("Traffic / congestion", r"\btraffic\b|\bcongestion\b|\bheavy volume\b"),
    ("Accident / disabled vehicle", r"\baccident\b|\bdisabled vehicle\b|\bcrash\b|\bcollision\b"),
    ("Police / fire / emergency", r"\bpolice\b|\bfire department\b|\bemergency\b|\bmedical\b"),
    ("Construction / roadwork", r"\bconstruction\b|\broadwork\b|\broad work\b|\butility work\b|\bpaving\b"),
    ("Weather", r"\bweather\b|\bsnow\b|\bice\b|\bicy\b|\bflood(ing)?\b|\bstorm\b"),
    ("Special event / closure", r"\bevent\b|\bparade\b|\bclosure\b|\bclosed\b"),
]

con = exports.connect(exports.find_exports())
con.execute("SET TimeZone = 'America/New_York'")

# Trip runs of the six routes, keyed so route 88's "88C" trips also form their own slice.
con.execute("""
CREATE TEMP TABLE pt AS
SELECT t.service_date, t.trip_id, t.route_id, t.direction_id AS dir, t.headsign, t.block_id, t.start_time,
       t.n_stops_first, t.n_stops_last, t.vehicle_id,
       CASE WHEN t.route_id = '88' AND t.headsign LIKE '88C%' THEN '88C' END AS variant
FROM trips t WHERE t.route_id IN ('87','119','126','85','88','2') AND t.service_date >= DATE '2026-11-06'""")
con.execute("""
CREATE TEMP TABLE keys AS
SELECT *, route_id AS rkey FROM pt UNION ALL SELECT *, '88C' AS rkey FROM pt WHERE variant = '88C'""")
con.execute("""
CREATE TEMP TABLE arr AS
SELECT k.rkey, a.service_date, a.trip_id, a.direction_id AS dir, a.stop_id, a.stop_name, a.stop_lat, a.stop_lon,
       a.stop_sequence, a.dist_mi, a.sched_ts, a.arrival_est_ts, a.delay_est_s,
       hour(timezone('America/New_York', a.sched_ts)) AS h,
       dayofweek(a.service_date) IN (0, 6) AS weekend, k.n_stops_last
FROM arrivals a JOIN keys k USING (service_date, trip_id)""")


def q(sql):
    return con.sql(sql).df()


def records(df):
    return json.loads(df.to_json(orient="records"))


fares = json.load(open(FARES, encoding="utf-8"))
fare_by_route = {r["route"]: r for r in fares["routes"]}
names = q("SELECT route_id, route_short_name, route_long_name FROM routes WHERE route_id IN ('87','119','126','85','88','2')")
names = {r.route_id: r.route_long_name for r in names.itertuples()}

# ---------------------------------------------------------------- per-route summaries
summary = q("""
SELECT rkey, count(*) AS arrivals, count(DISTINCT (service_date, trip_id)) AS trip_runs,
       round(100 * avg((delay_est_s BETWEEN -60 AND 300)::int), 1) AS on_time_pct,
       round(100 * avg((delay_est_s > 600)::int), 1) AS late10_pct,
       round(median(delay_est_s) / 60, 1) AS median_delay_min,
       round(quantile_cont(delay_est_s, 0.9) / 60, 1) AS p90_delay_min
FROM arr GROUP BY 1""").set_index("rkey")

hourly = q("""
SELECT rkey, CASE WHEN weekend THEN 'weekend' ELSE 'weekday' END AS days, h,
       count(*) AS arrivals,
       round(100 * avg((delay_est_s BETWEEN -60 AND 300)::int), 1) AS on_time_pct,
       round(100 * avg((delay_est_s > 600)::int), 1) AS late10_pct,
       round(median(delay_est_s) / 60, 1) AS median_delay_min,
       round(quantile_cont(delay_est_s, 0.9) / 60, 1) AS p90_delay_min
FROM arr GROUP BY ALL ORDER BY rkey, days, h""")

# trips starting per hour, averaged per day (frequency), from scheduled start times
starts = q(f"""
WITH s AS (
  SELECT rkey, service_date, dir, CAST(split_part(start_time, ':', 1) AS INT) % 24 AS h,
         CASE WHEN dayofweek(service_date) IN (0, 6) THEN 'weekend' ELSE 'weekday' END AS days
  FROM keys WHERE start_time IS NOT NULL AND service_date NOT IN ({SKIP_SQL})),
nd AS (SELECT days, count(DISTINCT service_date) AS ndays FROM s GROUP BY 1)
SELECT rkey, s.days, h, round(count(*)::DOUBLE / any_value(ndays), 1) AS trips_per_day
FROM s JOIN nd USING (days) GROUP BY ALL ORDER BY rkey, s.days, h""")

crowd = q("""
WITH v AS (
  SELECT k.rkey, hour(timezone('America/New_York', p.vehicle_ts)) AS h,
         CASE WHEN dayofweek(timezone('America/New_York', p.vehicle_ts)) IN (0, 6) THEN 'weekend' ELSE 'weekday' END AS days,
         p.occupancy
  FROM vehicle_positions p JOIN (SELECT DISTINCT rkey, trip_id FROM keys) k USING (trip_id))
SELECT rkey, days, h, count(*) AS pings, round(100 * avg((occupancy = 'FULL')::int), 2) AS full_pct
FROM v GROUP BY ALL HAVING count(*) >= 200 ORDER BY rkey, days, h""")

crowd_dir = q("""
WITH v AS (
  SELECT k.rkey, k.headsign, hour(timezone('America/New_York', p.vehicle_ts)) AS h, p.occupancy
  FROM vehicle_positions p JOIN (SELECT DISTINCT rkey, trip_id, headsign FROM keys) k USING (trip_id)
  WHERE dayofweek(timezone('America/New_York', p.vehicle_ts)) BETWEEN 1 AND 5)
SELECT rkey, headsign, count(*) AS pings, round(100 * avg((occupancy = 'FULL')::int), 2) AS full_pct
FROM v WHERE h IN (6, 7, 8, 16, 17, 18) GROUP BY ALL HAVING count(*) >= 300 ORDER BY rkey, full_pct DESC""")

per_day = q(f"""
SELECT rkey, CASE dayofweek(service_date) WHEN 0 THEN 'sunday' WHEN 6 THEN 'saturday' ELSE 'weekday' END AS days,
       dir, round(count(*)::DOUBLE / count(DISTINCT service_date), 0) AS trips_per_day
FROM keys WHERE service_date NOT IN ({SKIP_SQL}) AND service_date >= DATE '2026-11-06'
GROUP BY ALL ORDER BY rkey, days, dir""")

# ---------------------------------------------------------------- timetable (recent normal week)
days_sql = ",".join(f"DATE '{d}'" for d in TT_DAYS)
tt = q(f"""
SELECT rkey, CASE dayofweek(service_date) WHEN 0 THEN 'sunday' WHEN 6 THEN 'saturday' ELSE 'weekday' END AS days,
       dir, substr(start_time, 1, 5) AS t, any_value(headsign) AS headsign, count(DISTINCT service_date) AS seen_days
FROM keys WHERE service_date IN ({days_sql}) AND start_time IS NOT NULL
GROUP BY ALL ORDER BY rkey, days, dir, t""")
dir_heads = q("""
SELECT rkey, dir, mode(regexp_replace(headsign, '^\\S+\\s+', '')) AS towards, count(*) AS n
FROM keys GROUP BY ALL ORDER BY rkey, dir""")
travel = q("""
WITH tr AS (SELECT rkey, service_date, trip_id, dir,
                   (epoch(max(arrival_est_ts)) - epoch(min(arrival_est_ts))) / 60 AS mins, count(*) AS n
            FROM arr GROUP BY ALL HAVING count(*) >= 8)
SELECT rkey, dir, round(median(mins), 0) AS median_trip_min, round(quantile_cont(mins, 0.9), 0) AS p90_trip_min
FROM tr GROUP BY ALL ORDER BY rkey, dir""")

# ---------------------------------------------------------------- lateness at hubs and at the end of the line
hub_case = " ".join(
    f"WHEN 6371000*2*asin(sqrt(pow(sin(radians(stop_lat-({la}))/2),2)+cos(radians(({la})))*cos(radians(stop_lat))"
    f"*pow(sin(radians(stop_lon-({lo}))/2),2))) <= 300 THEN '{n}'" for n, (la, lo) in HUBS.items())
hub_arr = q(f"""
WITH x AS (SELECT *, CASE {hub_case} END AS hub FROM arr WHERE NOT weekend AND dist_mi > 0.5)
SELECT rkey, hub, CASE WHEN h BETWEEN 6 AND 8 THEN 'AM rush' WHEN h BETWEEN 16 AND 18 THEN 'PM rush' ELSE 'other hours' END AS period,
       count(*) AS arrivals, round(100 * avg((delay_est_s BETWEEN -60 AND 300)::int), 1) AS on_time_pct,
       round(median(delay_est_s) / 60, 1) AS median_delay_min, round(quantile_cont(delay_est_s, 0.9) / 60, 1) AS p90_delay_min
FROM x WHERE hub IS NOT NULL GROUP BY ALL HAVING count(*) >= 30 ORDER BY rkey, hub, period""")
end_line = q("""
WITH last AS (
  SELECT rkey, service_date, trip_id, arg_max(delay_est_s, stop_sequence) AS d, arg_max(stop_name, stop_sequence) AS stop,
         arg_max(h, stop_sequence) AS h, any_value(weekend) AS weekend, any_value(n_stops_last) AS left_
  FROM arr GROUP BY ALL)
SELECT rkey, CASE WHEN h BETWEEN 6 AND 8 THEN 'AM rush' WHEN h BETWEEN 16 AND 18 THEN 'PM rush' ELSE 'other hours' END AS period,
       count(*) AS trips, round(100 * avg((d BETWEEN -60 AND 300)::int), 1) AS on_time_pct,
       round(100 * avg((d > 600)::int), 1) AS late10_pct, round(median(d) / 60, 1) AS median_delay_min
FROM last WHERE NOT weekend AND left_ <= 1 GROUP BY ALL ORDER BY rkey, period""")
# where along the route the delay is added (the stretch with the biggest median gain, weekdays)
growth = q("""
WITH s AS (SELECT rkey, dir, stop_name, median(dist_mi) AS mi, median(delay_est_s) / 60 AS med, count(*) AS n
           FROM arr WHERE NOT weekend GROUP BY ALL HAVING count(*) >= 200),
o AS (SELECT *, lag(med) OVER (PARTITION BY rkey, dir ORDER BY mi) AS prev_med,
             lag(stop_name) OVER (PARTITION BY rkey, dir ORDER BY mi) AS prev_stop FROM s)
SELECT rkey, dir, prev_stop AS from_stop, stop_name AS to_stop, round(med - prev_med, 1) AS gain_min, round(med, 1) AS median_at_stop
FROM o WHERE prev_med IS NOT NULL QUALIFY row_number() OVER (PARTITION BY rkey, dir ORDER BY med - prev_med DESC) <= 2
ORDER BY rkey, dir, gain_min DESC""")

# ---------------------------------------------------------------- reported causes (alerts)
al = q("""SELECT unnest(route_ids) AS route_id, category, description,
                 timezone('America/New_York', first_seen) AS first_seen FROM alerts""")
al = al[al.route_id.isin(["87", "119", "126", "85", "88", "2"])].copy()
al["cause"] = None
for label, rx in CAUSES:
    al.loc[al.cause.isna() & al.description.str.contains(rx, case=False, regex=True), "cause"] = label
cause_tab = al.dropna(subset=["cause"]).groupby(["route_id", "cause"]).size().reset_index(name="alerts")
cat_tab = al.groupby(["route_id", "category"]).size().reset_index(name="alerts")

# ---------------------------------------------------------------- vanished trips and the wait for the next bus
vanish = q("""
WITH tr AS (
  SELECT k.rkey, k.service_date, k.trip_id, k.dir, k.n_stops_first, k.n_stops_last,
         (SELECT count(*) FROM arr a WHERE a.service_date = k.service_date AND a.trip_id = k.trip_id AND a.rkey = k.rkey) AS seen
  FROM keys k WHERE k.n_stops_last >= 5),
v AS (SELECT * FROM tr WHERE seen >= 3),
nxt AS (   -- first stop the vanished bus never reached
  SELECT v.rkey, v.service_date, v.trip_id, v.dir, s.stop_id, s.sched_ts, s.stop_name
  FROM v JOIN stop_events s ON s.service_date = v.service_date AND s.trip_id = v.trip_id
  WHERE s.gone_reason = 'trip_dropped'
  QUALIFY row_number() OVER (PARTITION BY v.rkey, v.service_date, v.trip_id ORDER BY s.stop_sequence) = 1),
w AS (
  SELECT n.*, (SELECT min(a.arrival_est_ts) FROM arr a
               WHERE a.rkey = n.rkey AND a.dir = n.dir AND a.stop_id = n.stop_id
                 AND a.arrival_est_ts > n.sched_ts - INTERVAL 2 MINUTE AND a.trip_id <> n.trip_id
                 AND a.arrival_est_ts < n.sched_ts + INTERVAL 3 HOUR) AS next_arr
  FROM nxt n)
SELECT rkey, count(*) AS vanished, count(next_arr) AS with_next,
       round(median((epoch(next_arr) - epoch(sched_ts)) / 60), 0) AS median_wait_min,
       round(quantile_cont((epoch(next_arr) - epoch(sched_ts)) / 60, 0.9), 0) AS p90_wait_min,
       round(100 * avg(((epoch(next_arr) - epoch(sched_ts)) / 60 <= 20)::int) FILTER (WHERE next_arr IS NOT NULL), 0) AS within_20_pct
FROM w GROUP BY 1""").set_index("rkey")
runs_total = q("SELECT rkey, count(*) AS runs FROM keys GROUP BY 1").set_index("rkey")
headway = q("""
WITH s AS (SELECT rkey, service_date, dir, start_time FROM keys
           WHERE dayofweek(service_date) BETWEEN 1 AND 5 AND start_time IS NOT NULL
             AND CAST(split_part(start_time, ':', 1) AS INT) BETWEEN 6 AND 18),
g AS (SELECT rkey, (CAST(split_part(start_time,':',1) AS INT)*60 + CAST(split_part(start_time,':',2) AS INT))
           - lag(CAST(split_part(start_time,':',1) AS INT)*60 + CAST(split_part(start_time,':',2) AS INT))
             OVER (PARTITION BY rkey, service_date, dir ORDER BY start_time) AS gap FROM s)
SELECT rkey, round(median(gap), 0) AS daytime_headway_min FROM g WHERE gap > 0 GROUP BY 1""").set_index("rkey")

# ---------------------------------------------------------------- how delays are handled
handling = q("""
WITH run AS (
  SELECT a.rkey, a.service_date, a.trip_id, any_value(k.block_id) AS block_id,
         arg_min(a.delay_est_s, a.stop_sequence) AS first_d, arg_max(a.delay_est_s, a.stop_sequence) AS end_d,
         arg_min(a.dist_mi, a.stop_sequence) AS first_mi, arg_min(a.sched_ts, a.stop_sequence) AS first_sched,
         arg_max(a.sched_ts, a.stop_sequence) AS end_sched, count(*) AS n
  FROM arr a JOIN keys k ON k.service_date = a.service_date AND k.trip_id = a.trip_id AND k.rkey = a.rkey
  GROUP BY 1, 2, 3 HAVING count(*) >= 5),
rec AS (SELECT rkey, count(*) FILTER (WHERE first_d > 300) AS late_starts,
               round(100 * avg((end_d <= 300)::int) FILTER (WHERE first_d > 300), 1) AS late_start_ended_on_time_pct,
               round(100 * avg((end_d > first_d + 120)::int) FILTER (WHERE first_d > 300), 1) AS late_start_got_worse_pct,
               round(median((end_d - first_d) / 60.0), 1) AS median_change_min,
               round(100 * avg((end_d > first_d + 120)::int), 1) AS all_got_worse_pct,
               round(100 * avg((first_d < -60)::int), 1) AS left_early_pct
        FROM run GROUP BY 1),
seq AS (SELECT *, lead(first_d) OVER w AS next_first_d, lead(first_sched) OVER w AS next_sched, lead(first_mi) OVER w AS next_mi
        FROM run WHERE block_id IS NOT NULL WINDOW w AS (PARTITION BY rkey, service_date, block_id ORDER BY first_sched)),
kn AS (SELECT rkey, round(median((epoch(next_sched) - epoch(end_sched)) / 60), 0) AS median_layover_min,
              round(100 * avg((next_first_d > 300)::int) FILTER (WHERE end_d > 600), 1) AS next_late_after_late_pct,
              round(100 * avg((next_first_d > 300)::int) FILTER (WHERE end_d <= 300), 1) AS next_late_after_on_time_pct
       FROM seq WHERE next_first_d IS NOT NULL AND next_mi < 0.05
         AND epoch(next_sched) - epoch(end_sched) BETWEEN 0 AND 7200 GROUP BY 1)
SELECT * FROM rec LEFT JOIN kn USING (rkey)""").set_index("rkey")
cancels = q("""
SELECT r AS route_id, count(*) AS cancellations FROM (SELECT unnest(route_ids) AS r, description FROM alerts)
WHERE regexp_matches(description, '(will not|did not) operate', 'i') GROUP BY 1""").set_index("route_id")

span = q("SELECT min(service_date)::VARCHAR AS a, max(service_date)::VARCHAR AS b FROM keys").iloc[0]

# ---------------------------------------------------------------- assemble
out_routes = []
for key in ORDER:
    base = "88" if key == "88C" else key
    sel = lambda df, col="rkey": df[df[col] == key]
    fr = fare_by_route.get(base, {})
    s = summary.loc[key] if key in summary.index else None
    h = hourly[hourly.rkey == key]
    rush = h[(h.days == "weekday") & h.h.isin([6, 7, 8, 16, 17, 18])]
    van = vanish.loc[key].to_dict() if key in vanish.index else {}
    out_routes.append({
        "key": key, "route": base, "variant": key == "88C",
        "label": "88C (via Central Ave)" if key == "88C" else key,
        "name": names.get(base, ""),
        "timetable_issued": fr.get("timetable_issued"),
        "directions": records(sel(dir_heads)[["dir", "towards"]]),
        "summary": None if s is None else {k: (None if pd.isna(v) else float(v)) for k, v in s.items()},
        "hourly": records(h.drop(columns="rkey")),
        "rush_peak_hour": None if rush.empty else int(rush.sort_values("median_delay_min", ascending=False).iloc[0].h),
        "starts_per_hour": records(sel(starts).drop(columns="rkey")),
        "trips_per_day": records(sel(per_day).drop(columns="rkey")),
        "daytime_headway_min": float(headway.loc[key].daytime_headway_min) if key in headway.index else None,
        "timetable": records(sel(tt).drop(columns="rkey")),
        "travel_time": records(sel(travel).drop(columns="rkey")),
        "crowding": records(sel(crowd).drop(columns="rkey")),
        "crowding_by_direction": records(sel(crowd_dir).drop(columns="rkey")),
        "hub_arrivals": records(sel(hub_arr).drop(columns="rkey")),
        "end_of_line": records(sel(end_line).drop(columns="rkey")),
        "delay_growth": records(sel(growth).drop(columns="rkey")),
        "causes": records(cause_tab[cause_tab.route_id == base].drop(columns="route_id")) if key != "88C" else [],
        "alert_categories": records(cat_tab[cat_tab.route_id == base].drop(columns="route_id")) if key != "88C" else [],
        "cancellations": int(cancels.loc[base].cancellations) if base in cancels.index and key != "88C" else 0,
        "vanished": {"trips": int(van.get("vanished", 0)), "of_runs": int(runs_total.loc[key].runs) if key in runs_total.index else 0,
                     "with_next": int(van.get("with_next", 0)),
                     "median_wait_min": None if pd.isna(van.get("median_wait_min", float("nan"))) else float(van["median_wait_min"]),
                     "p90_wait_min": None if pd.isna(van.get("p90_wait_min", float("nan"))) else float(van["p90_wait_min"]),
                     "within_20_pct": None if pd.isna(van.get("within_20_pct", float("nan"))) else float(van["within_20_pct"])},
        "handling": {k: (None if pd.isna(v) else float(v)) for k, v in handling.loc[key].items()} if key in handling.index else None,
        "fares": None if key == "88C" else fr,
    })

payload = {
    "built": dt.date.today().isoformat(), "data_from": span.a, "data_to": span.b,
    "timetable_days": TT_DAYS,
    "fare_tables": fares["fare_tables"], "fare_effective": fares["effective"], "fare_sources": fares["sources"], "fare_notes": fares["notes"],
    "routes": out_routes,
}
os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, "w", encoding="utf-8") as f:
    json.dump(payload, f, separators=(",", ":"))
print(f"written {OUT} ({os.path.getsize(OUT) / 1e3:.0f} kB)")
for r in out_routes:
    print(r["key"], r["summary"] and r["summary"]["on_time_pct"], "vanished", r["vanished"]["trips"], "wait", r["vanished"]["median_wait_min"],
          "tt", len(r["timetable"]), "issued", r["timetable_issued"])
