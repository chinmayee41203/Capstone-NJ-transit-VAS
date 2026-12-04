"""Check the combined exports: coverage, duplicates at the boundary, collection gaps, volume per day."""
import os
import time

import exports

t = time.time()
ex = exports.find_exports()
print("exports:", [os.path.basename(e) for e in ex])
con = exports.connect(ex)
q = lambda s: print(con.sql(s).df().to_string(index=False), "\n")

q("""SELECT min(timezone('America/New_York', fetch_ts)) AS first_fetch, max(timezone('America/New_York', fetch_ts)) AS last_fetch,
            count(*) AS snapshots FROM snapshots WHERE feed = 'trip_updates'""")
q("SELECT count(*) AS arrivals, count(DISTINCT route_id) AS routes, count(DISTINCT stop_id) AS stops, count(DISTINCT service_date) AS days FROM arrivals")
q("""SELECT count(*) AS duplicate_groups, coalesce(sum(n) - count(*), 0) AS extra_rows FROM (
       SELECT service_date, trip_id, stop_id, sched_ts, count(*) AS n FROM stop_events GROUP BY ALL HAVING n > 1)""")
print("Collection gaps over 2 minutes (trip updates):")
q("""WITH s AS (SELECT fetch_ts, lag(fetch_ts) OVER (ORDER BY fetch_ts) AS prev FROM snapshots WHERE feed = 'trip_updates')
     SELECT timezone('America/New_York', prev) AS gap_from, timezone('America/New_York', fetch_ts) AS gap_to,
            round((epoch(fetch_ts) - epoch(prev)) / 60, 1) AS gap_min
     FROM s WHERE epoch(fetch_ts) - epoch(prev) > 120 ORDER BY gap_min DESC LIMIT 15""")
q("""SELECT service_date, dayname(service_date)[:3] AS dow, count(*) AS arrivals, count(DISTINCT hour_local) AS hours,
            round(100 * avg(on_time::int), 1) AS on_time_pct
     FROM arrivals GROUP BY ALL ORDER BY 1""")
print(f"{time.time() - t:.0f}s")
