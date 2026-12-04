"""Data for Hub mode on the Hubs page: pick your hub, leaving or arriving, weekday or weekend, and a time,
and get two decisions: when to be at the stop, and how much buffer to leave when you arrive.

Hub stop     = any stop within 300 m of the terminal (same points as carried_by_window.py / hubStories.js).
Leaving      = you board at the hub. Every bus that serves a hub stop and goes on at least half a mile
               (buses that start there and buses passing through). Measured at the first hub stop it serves.
               Buses that START at the hub are measured at the gate (origin stop), and only from Fri Nov 20,
               because before NJ Transit's Nov 19 feed change the gate was not in the feed. Gate times are
               approximate (analysis/gps_check/gps_check.md).
Arriving     = you get off at the hub. Every bus that reaches a hub stop and did not start there. Measured at
               the last hub stop it serves (the terminal itself, for buses that end there).
Arrival time = the last prediction before the stop left the feed (the export's rule). At a trip's final stop
               NJ Transit drops the whole trip instead of the stop, so the export's `arrivals` view leaves those
               out. They behave the same (the trip disappears 5.2-6.0 min after the last prediction, exactly
               like a passed stop), so we keep them when the trip vanished 3-10 min after that prediction.
Time         = the scheduled time at the measuring stop.
Days         = weekday / weekend. Thanksgiving (Thu Nov 26) runs a holiday schedule and is left out.

    .venv/Scripts/python.exe scripts/build_hub_mode.py

Writes web/public/data/hub_mode.json.
"""
import datetime
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import exports  # noqa: E402

HUBS = [  # key, name, lat, lon
    ("pabt", "Port Authority", 40.7569, -73.9906),
    ("jsq", "Journal Square", 40.7331, -74.0629),
    ("hob", "Hoboken Terminal", 40.7350, -74.0275),
    ("npk", "Newark Penn", 40.7347, -74.1644),
    ("sec", "Secaucus Junction", 40.7612, -74.0758),
]
RADIUS_M = 300
GATE_FROM = "2026-11-20"
HOLIDAYS = ("2026-11-26",)
LO, HI = -10, 60                       # minute histogram: bin 0 = 10+ min early ... last bin = 60+ min late
NBIN = HI - LO + 1
MI_STEP, MI_MAX = 0.5, 10.0            # miles-from-hub profile

con = exports.connect(exports.find_exports())


def dist_sql(lat_col, lon_col, la, lo):
    return (f"6371000*2*asin(sqrt(pow(sin(radians({lat_col}-({la}))/2),2)+cos(radians(({la})))*cos(radians({lat_col}))"
            f"*pow(sin(radians({lon_col}-({lo}))/2),2)))")


def hub_case(lat_col, lon_col):
    return "CASE " + " ".join(f"WHEN {dist_sql(lat_col, lon_col, la, lo)} <= {RADIUS_M} THEN '{k}'"
                              for k, _, la, lo in HUBS) + " END"


holidays = ", ".join(f"DATE '{d}'" for d in HOLIDAYS)
bbox = (f"stop_lat BETWEEN {min(h[2] for h in HUBS) - 0.01} AND {max(h[2] for h in HUBS) + 0.01} AND "
        f"stop_lon BETWEEN {min(h[3] for h in HUBS) - 0.01} AND {max(h[3] for h in HUBS) + 0.01}")

con.execute("""
CREATE TEMP TABLE shp AS
SELECT shape_id, arg_min(shape_pt_lat, shape_pt_sequence) AS o_lat, arg_min(shape_pt_lon, shape_pt_sequence) AS o_lon
FROM shapes GROUP BY 1""")
con.execute(f"""
CREATE TEMP TABLE runs AS
SELECT DISTINCT t.service_date, t.trip_id, {hub_case('o_lat', 'o_lon')} AS origin_hub
FROM trips t JOIN shp s USING (shape_id) WHERE t.service_date NOT IN ({holidays})""")

# Observed arrivals, including the final stop of trips that vanished on arrival.
con.execute(f"""
CREATE TEMP TABLE ev AS
SELECT e.service_date, e.trip_id, e.route_id, e.stop_sequence AS seq, e.dist_mi AS mi,
       hour(timezone('America/New_York', e.sched_ts)) AS hour,
       coalesce(e.delay_est_s, epoch(e.last_pred_ts - e.sched_ts)) AS delay_s,
       CASE WHEN {bbox} THEN {hub_case('stop_lat', 'stop_lon')} END AS hub, r.origin_hub
FROM stop_events e JOIN runs r USING (service_date, trip_id)
WHERE e.delay_valid AND e.dist_mi IS NOT NULL
  AND ((e.gone_reason = 'stop_dropped' AND e.delay_est_s IS NOT NULL)
    OR (e.gone_reason = 'trip_dropped' AND epoch(e.gone_at - e.last_pred_ts) BETWEEN 180 AND 600))""")
con.execute("DELETE FROM ev WHERE delay_s NOT BETWEEN -1800 AND 7200")

# One measuring stop per trip run, hub and direction.
con.execute(f"""
CREATE TEMP TABLE th AS
SELECT service_date, trip_id, hub, any_value(route_id) AS route_id, any_value(origin_hub) AS origin_hub,
       min(seq) AS first_seq, max(seq) AS last_seq
FROM ev WHERE hub IS NOT NULL GROUP BY 1, 2, 3""")
con.execute("CREATE TEMP TABLE tmax AS SELECT service_date, trip_id, max(mi) AS max_mi FROM ev GROUP BY 1, 2")
con.execute(f"""
CREATE TEMP TABLE m AS
SELECT 'leave' AS dir, th.hub, th.service_date, th.trip_id, th.route_id, e.seq, e.mi, e.hour, e.delay_s,
       th.origin_hub = th.hub AS from_gate
FROM th JOIN ev e ON e.service_date = th.service_date AND e.trip_id = th.trip_id AND e.seq = th.first_seq
JOIN tmax t ON t.service_date = th.service_date AND t.trip_id = th.trip_id
WHERE CASE WHEN th.origin_hub = th.hub THEN e.mi < 0.05 AND th.service_date >= DATE '{GATE_FROM}'
           ELSE t.max_mi >= e.mi + 0.5 END
UNION ALL
SELECT 'arrive', th.hub, th.service_date, th.trip_id, th.route_id, e.seq, e.mi, e.hour, e.delay_s, false
FROM th JOIN ev e ON e.service_date = th.service_date AND e.trip_id = th.trip_id AND e.seq = th.last_seq
WHERE th.origin_hub IS DISTINCT FROM th.hub""")
con.execute("""ALTER TABLE m ADD COLUMN weekend BOOLEAN""")
con.execute("""UPDATE m SET weekend = dayofweek(service_date) IN (0, 6)""")

span = con.sql("SELECT min(service_date)::VARCHAR, max(service_date)::VARCHAR FROM m").fetchall()[0]
PERIOD = "CASE WHEN m.hour BETWEEN 6 AND 8 THEN 'AM' WHEN m.hour BETWEEN 16 AND 18 THEN 'PM' ELSE 'Other' END"

# 1. Minute histograms: hub x dir x day type x hour.
hist = {k: {d: {w: [[0] * NBIN for _ in range(24)] for w in ("weekday", "weekend")} for d in ("leave", "arrive")}
        for k, *_ in HUBS}
for hub, d, weekend, hour, b, n in con.sql(f"""
    SELECT hub, dir, weekend, hour, least(greatest(floor(delay_s / 60.0), {LO}), {HI}) - ({LO}) AS b, count(*)
    FROM m GROUP BY ALL""").fetchall():
    hist[hub][d]["weekend" if weekend else "weekday"][int(hour)][int(b)] = n

# 2. Carried share for buses that start at the hub (gate observed, Nov 20 on): of trips that end more than
#    5 min late, the share already more than 5 min late at the gate.
carried = {}
for hub, weekend, period, late, pct in con.sql(f"""
    WITH t AS (
      SELECT m.hub, m.weekend, {PERIOD} AS period, m.delay_s AS gate_s,
             (SELECT arg_max(delay_s, seq) FROM ev WHERE ev.service_date = m.service_date AND ev.trip_id = m.trip_id) AS end_s
      FROM m WHERE m.dir = 'leave' AND m.from_gate)
    SELECT hub, weekend, period, count(*) FILTER (WHERE end_s > 300),
           round(100 * avg((gate_s > 300)::INT) FILTER (WHERE end_s > 300), 1)
    FROM t GROUP BY ALL""").fetchall():
    carried.setdefault(hub, {}).setdefault("weekend" if weekend else "weekday", {})[period] = {"late": late, "carried": pct}

# 3. Miles-from-hub profile: typical and 9-in-10 delay at each distance, after leaving / before arriving.
profile = {}
for hub, d, weekend, period, b, n, p50, p90 in con.sql(f"""
    WITH e AS (
      SELECT m.hub, m.dir, m.weekend, {PERIOD} AS period,
             CASE WHEN m.dir = 'leave' THEN ev.mi - m.mi ELSE m.mi - ev.mi END AS rel, ev.delay_s
      FROM m JOIN ev ON ev.service_date = m.service_date AND ev.trip_id = m.trip_id
      WHERE (m.dir = 'leave' AND ev.seq >= m.seq) OR (m.dir = 'arrive' AND ev.seq <= m.seq))
    SELECT hub, dir, weekend, period, floor(rel / {MI_STEP}) AS b, count(*),
           quantile_cont(delay_s, 0.5) / 60, quantile_cont(delay_s, 0.9) / 60
    FROM e WHERE rel BETWEEN 0 AND {MI_MAX} GROUP BY ALL HAVING count(*) >= 40 ORDER BY b""").fetchall():
    profile.setdefault(hub, {}).setdefault(d, {}).setdefault("weekend" if weekend else "weekday", {}) \
        .setdefault(period, []).append([round(b * MI_STEP, 1), n, round(p50, 1), round(p90, 1)])

# 4. Routes at the measuring stop.
routes = {}
names = {r: (s, ln) for r, s, ln in con.sql("SELECT route_id, route_short_name, route_long_name FROM routes").fetchall()}
for hub, d, route, weekend, period, n, p10, p50, p90, ok, early in con.sql(f"""
    SELECT hub, dir, route_id, weekend, {PERIOD} AS period, count(*),
           quantile_cont(delay_s, 0.1) / 60, quantile_cont(delay_s, 0.5) / 60, quantile_cont(delay_s, 0.9) / 60,
           avg((delay_s BETWEEN -60 AND 300)::INT), avg((delay_s < -60)::INT)
    FROM m GROUP BY ALL HAVING count(*) >= 20""").fetchall():
    s, ln = names.get(route, (route, ""))
    routes.setdefault(hub, {}).setdefault(d, []).append({
        "route": s, "name": ln, "days": "weekend" if weekend else "weekday", "period": period, "n": n,
        "p10": round(p10, 1), "p50": round(p50, 1), "p90": round(p90, 1),
        "on_time": round(100 * ok, 1), "early": round(100 * early, 1)})

counts = {f"{h}/{d}": n for h, d, n in con.sql("SELECT hub, dir, count(*) FROM m GROUP BY ALL ORDER BY 1, 2").fetchall()}
print("trip runs measured:", counts)
print("of leaving, measured at the gate:",
      dict(con.sql("SELECT hub, round(100 * avg(from_gate::INT)) FROM m WHERE dir = 'leave' GROUP BY 1").fetchall()))

payload = {
    "built": datetime.date.today().isoformat(), "data_from": span[0], "data_to": span[1],
    "gate_from": GATE_FROM, "holidays_left_out": list(HOLIDAYS),
    "hubs": [{"key": k, "name": n, "lat": la, "lon": lo} for k, n, la, lo in HUBS],
    "bins": {"lo": LO, "hi": HI}, "mi_step": MI_STEP, "counts": counts,
    "hist": hist, "carried": carried, "profile": profile, "routes": routes,
}
out = os.path.join(exports.ROOT, "web", "public", "data", "hub_mode.json")
with open(out, "w", encoding="utf-8") as f:
    json.dump(payload, f, separators=(",", ":"))
print(f"written {out} ({os.path.getsize(out) / 1024:.0f} KB)")
