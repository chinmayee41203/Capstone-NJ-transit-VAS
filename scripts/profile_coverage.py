"""Profile collection coverage: snapshot gaps, per-day volume, data quality flags."""
import os, sys, duckdb
os.chdir(os.path.join(os.path.dirname(__file__), "..", "njt_bus_2026-11-06_2026-11-11"))
con = duckdb.connect()
con.execute(open("views.sql").read())
q = lambda s: print(con.sql(s).df().to_string(index=False), "\n")

print("== Collector gaps > 90 s (trip_updates feed) ==")
q("""
WITH s AS (SELECT fetch_ts, lag(fetch_ts) OVER (ORDER BY fetch_ts) AS prev
           FROM snapshots WHERE feed='trip_updates')
SELECT timezone('America/New_York', prev) AS gap_start_local,
       timezone('America/New_York', fetch_ts) AS gap_end_local,
       round(epoch(fetch_ts) - epoch(prev)) AS gap_s
FROM s WHERE epoch(fetch_ts) - epoch(prev) > 90 ORDER BY gap_s DESC LIMIT 25""")

q("""SELECT count(*) FILTER (WHERE g > 90) AS n_gaps_over_90s,
            round(sum(g) FILTER (WHERE g > 90)/60,1) AS total_gap_min,
            round(median(g),1) AS median_cadence_s
     FROM (SELECT epoch(fetch_ts) - epoch(lag(fetch_ts) OVER (ORDER BY fetch_ts)) g
           FROM snapshots WHERE feed='trip_updates')""")

print("== Per service day ==")
q("""SELECT service_date, dayname(service_date) AS dow, count(*) AS arrivals,
            count(DISTINCT trip_id) AS trips, count(DISTINCT route_id) AS routes,
            round(100*avg(on_time::int),1) AS on_time_pct, round(median(delay_min),2) AS med_delay
     FROM arrivals GROUP BY ALL ORDER BY 1""")

print("== Feed size by local hour (entities in trip_updates, median) ==")
q("""SELECT hour(timezone('America/New_York', fetch_ts)) h, median(n_entities) trips_active
     FROM snapshots WHERE feed='trip_updates' GROUP BY 1 ORDER BY 1""")

print("== Delay distribution (min) ==")
q("""SELECT round(quantile_cont(delay_min,0.01),1) p1, round(quantile_cont(delay_min,0.1),1) p10,
            round(median(delay_min),1) p50, round(quantile_cont(delay_min,0.9),1) p90,
            round(quantile_cont(delay_min,0.99),1) p99,
            round(100*avg((delay_min< -1)::int),1) pct_early
     FROM arrivals""")

print("== Route counts by sample size ==")
q("""SELECT count(*) FILTER (WHERE n_arrivals>=100) r_ge100, count(*) FILTER (WHERE n_arrivals>=1000) r_ge1000,
            count(*) total FROM route_reliability""")

print("== Alerts by category ==")
q("SELECT category, count(*) n, count(DISTINCT alert_id) ids FROM alerts GROUP BY 1 ORDER BY 2 DESC")
q("SELECT header, left(description,140) d FROM alerts WHERE category='cancellation' LIMIT 5")

print("== Headway feasibility: arrivals per (route,dir,stop,day) on busy routes ==")
q("""SELECT route_id, count(*) n_arr, count(DISTINCT stop_id) stops,
            round(count(*)/count(DISTINCT stop_id||service_date::varchar||direction_id::varchar),1) arr_per_stop_day
     FROM arrivals GROUP BY 1 ORDER BY 2 DESC LIMIT 10""")

print("== Occupancy FULL% by hour ==")
q("""SELECT hour_local, round(sum(full_pct*pings)/sum(pings),2) full_pct FROM crowding_by_route_hour GROUP BY 1 ORDER BY 1""")
