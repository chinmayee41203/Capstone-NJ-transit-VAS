-- Run from inside this folder:  duckdb -c ".read views.sql"   (or duckdb.sql(open('views.sql').read()) in Python)
-- All timestamps are UTC instants; *_local columns are America/New_York wall-clock time.
SET TimeZone = 'America/New_York';

CREATE OR REPLACE VIEW stop_events       AS SELECT * FROM 'parquet/stop_events.parquet';
CREATE OR REPLACE VIEW trips             AS SELECT * FROM 'parquet/trips.parquet';
CREATE OR REPLACE VIEW vehicle_positions AS SELECT * FROM 'parquet/vehicle_positions.parquet';
CREATE OR REPLACE VIEW alerts            AS SELECT * FROM 'parquet/alerts.parquet';
CREATE OR REPLACE VIEW snapshots         AS SELECT * FROM 'parquet/snapshots.parquet';
CREATE OR REPLACE VIEW routes            AS SELECT * FROM 'lookup/routes.parquet';
CREATE OR REPLACE VIEW stops             AS SELECT * FROM 'lookup/stops.parquet';
CREATE OR REPLACE VIEW shapes            AS SELECT * FROM 'lookup/shapes.parquet';
CREATE OR REPLACE VIEW gtfs_trips        AS SELECT * FROM 'lookup/gtfs_trips.parquet';

-- Observed arrivals: the clean analysis set (bus passed the stop, delay is plausible).
CREATE OR REPLACE VIEW arrivals AS
SELECT s.*,
       timezone('America/New_York', sched_ts)            AS sched_local,
       hour(timezone('America/New_York', sched_ts))      AS hour_local,
       delay_est_s / 60.0                                AS delay_min,
       delay_est_s BETWEEN -60 AND 300                   AS on_time   -- -1 to +5 min (common bus OTP band)
FROM stop_events s
WHERE gone_reason = 'stop_dropped' AND delay_valid;

CREATE OR REPLACE VIEW on_time_by_route_hour AS
SELECT route_id, hour_local, count(*) AS n,
       round(100 * avg(on_time::int), 1) AS on_time_pct,
       round(median(delay_min), 2)       AS median_delay_min
FROM arrivals GROUP BY ALL;

CREATE OR REPLACE VIEW route_reliability AS
SELECT a.route_id, r.route_short_name, r.route_long_name, '#' || r.route_color AS colour,
       count(*) AS n_arrivals, count(DISTINCT trip_id) AS n_trips,
       round(100 * avg(on_time::int), 1)            AS on_time_pct,
       round(median(delay_min), 2)                  AS median_delay_min,
       round(quantile_cont(delay_min, 0.9), 2)      AS p90_delay_min
FROM arrivals a LEFT JOIN routes r USING (route_id)
GROUP BY ALL;

CREATE OR REPLACE VIEW stop_reliability AS
SELECT stop_id, any_value(stop_name) AS stop_name, any_value(stop_lat) AS lat, any_value(stop_lon) AS lon,
       count(*) AS n_arrivals, count(DISTINCT route_id) AS n_routes,
       round(100 * avg(on_time::int), 1) AS on_time_pct,
       round(median(delay_min), 2)       AS median_delay_min
FROM arrivals GROUP BY stop_id;

-- How far along the route delay builds up (delay vs distance).
CREATE OR REPLACE VIEW delay_by_distance AS
SELECT route_id, direction_id, floor(dist_mi) AS mile, count(*) AS n, round(median(delay_min), 2) AS median_delay_min
FROM arrivals WHERE dist_mi IS NOT NULL GROUP BY ALL;

-- Real-time prediction quality: error of the 10-minute-ahead prediction vs the final arrival.
CREATE OR REPLACE VIEW prediction_accuracy AS
SELECT hour_local, count(*) AS n,
       round(median(abs(epoch(last_pred_ts) - epoch(pred_10m_ts))), 0)             AS median_abs_err_s,
       round(quantile_cont(abs(epoch(last_pred_ts) - epoch(pred_10m_ts)), 0.9), 0) AS p90_abs_err_s
FROM arrivals WHERE pred_10m_ts IS NOT NULL GROUP BY ALL;

CREATE OR REPLACE VIEW crowding_by_route_hour AS
SELECT route_id, hour(timezone('America/New_York', vehicle_ts)) AS hour_local, count(*) AS pings,
       round(100 * avg((occupancy = 'FULL')::int), 2) AS full_pct
FROM vehicle_positions GROUP BY ALL;

CREATE OR REPLACE VIEW alerts_by_route AS
SELECT route_id, category, count(*) AS n_alerts
FROM (SELECT unnest(route_ids) AS route_id, category FROM alerts) GROUP BY ALL;

CREATE OR REPLACE VIEW alert_vs_reliability AS
SELECT r.*, coalesce(a.n_alerts, 0) AS n_alerts, coalesce(a.n_delay_alerts, 0) AS n_delay_alerts
FROM route_reliability r
LEFT JOIN (SELECT route_id, sum(n_alerts) AS n_alerts,
                  sum(n_alerts) FILTER (WHERE category = 'delay') AS n_delay_alerts
           FROM alerts_by_route GROUP BY 1) a USING (route_id);

-- Route line geometry for maps: one shape per route/direction (the most used one).
CREATE OR REPLACE VIEW route_lines AS
WITH pick AS (
  SELECT route_id, direction_id, shape_id, count(*) AS n,
         row_number() OVER (PARTITION BY route_id, direction_id ORDER BY count(*) DESC) AS rk
  FROM gtfs_trips GROUP BY route_id, direction_id, shape_id)
SELECT p.route_id, p.direction_id, s.shape_id, s.shape_pt_sequence, s.shape_pt_lat AS lat, s.shape_pt_lon AS lon
FROM pick p JOIN shapes s USING (shape_id) WHERE rk = 1;
