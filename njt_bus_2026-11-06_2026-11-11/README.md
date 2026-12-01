# NJ Transit bus real-time dataset: 2026-11-06 to 2026-11-11

Archived from NJ Transit's public developer API (GTFS-Realtime). Every response was stored, then turned
into analysis tables. This folder is self-contained: data, schema, definitions, ready-made views.
**Start here, then see `DATA_DICTIONARY.md` for every column.**

## What was collected and how

| Feed (NJT GTFS-RT) | Polled every | What it contains |
|---|---|---|
| Trip updates (`getTripUpdates`) | 30 s | predicted arrival time and delay for every upcoming stop of every active bus trip |
| Vehicle positions (`getVehiclePositions`) | 30 s | GPS position, heading, crowding flag for every bus in service |
| Service alerts (`getAlerts`) | 5 min | detours, delays, cancellations as text plus affected routes/stops |
| Static schedule (`getGTFS`) | daily | routes, stops, shapes, scheduled trips (the `lookup/` tables) |

- Coverage: **2026-11-06 00:00 EST to 2026-11-11 14:59 EST** (local time). Snapshots per feed: alerts 1,621, trip_updates 16,196, vehicle_positions 16,185.
- Scope: NJ Transit **buses** statewide (NJ Transit's own bus feed; no rail or light rail).
- Raw responses were turned into tables like this. NJT re-publishes the full predictions every 30 s, and
  when a bus passes a stop, that stop **drops out of the feed**. Each `stop_events` row follows one predicted
  arrival through every snapshot until it disappeared. The disappearance time plus the last prediction gives
  the observed arrival (`arrival_est_ts`) and delay (`delay_est_s`).
- No personal data: vehicle and trip ids are NJT operational ids.

## Files

| Path | What |
|---|---|
| `parquet/stop_events.parquet` | 2,921,928 rows. **Main table:** one predicted/observed arrival per trip x stop |
| `parquet/trips.parquet` | 62,477 rows. One per trip run |
| `parquet/vehicle_positions.parquet` | 11,343,096 rows. GPS pings |
| `parquet/alerts.parquet` | 1,220 rows. Distinct service alerts |
| `parquet/snapshots.parquet` | 34,002 rows. Audit trail of every API response |
| `lookup/*.parquet` (+ `.csv`) | routes, stops, shapes (route geometry), gtfs_trips, agency from the static schedule |
| `csv/` | trips.csv and alerts.csv (full); stop_events_sample.csv and vehicle_positions_sample.csv (50,000 random rows each) for spreadsheet / Tableau use |
| `views.sql` | DuckDB views: arrivals, on-time by route and hour, route and stop reliability, delay vs distance, prediction accuracy, crowding, alerts vs reliability, route lines |
| `DATA_DICTIONARY.md` | every column: type, null %, range, meaning |
| `MANIFEST.json` | file list with sizes and sha256, export time, source schema version |

## Quick start

```python
import duckdb                      # pip install duckdb pandas pyarrow
con = duckdb.connect()
con.execute("SET TimeZone='America/New_York'")
import os; os.chdir("njt_bus_2026-11-06_2026-11-11")      # views.sql uses paths relative to this folder
con.execute(open("views.sql").read())
con.sql("SELECT * FROM route_reliability ORDER BY median_delay_min DESC LIMIT 10").df()
```

```python
import pandas as pd                # or plain pandas
se = pd.read_parquet("njt_bus_2026-11-06_2026-11-11/parquet/stop_events.parquet")
arr = se[(se.gone_reason == "stop_dropped") & se.delay_valid]     # observed arrivals
```

DuckDB CLI: `cd njt_bus_2026-11-06_2026-11-11 && duckdb -c ".read views.sql" -c "SELECT * FROM on_time_by_route_hour LIMIT 5"`.

## Rules for correct numbers (read before charting)

1. **For delay or on-time, use `stop_events` filtered to `gone_reason = 'stop_dropped' AND delay_valid`**
   (the `arrivals` view). Only those rows have an observed arrival. `trip_dropped` rows are stops the
   bus never reported passing (end of trip, cancellation, or data loss).
2. **Use `delay_est_s`, not `trips.delay_last_s`.** NJT's trip-level delay is usually 0 and unreliable.
3. On-time in the views is **-1 to +5 minutes** (`delay_est_s BETWEEN -60 AND 300`). Agencies define it
   differently; say which definition a chart uses.
4. **Timestamps are UTC instants.** Convert to America/New_York for hour-of-day charts
   (`timezone('America/New_York', ts)` in DuckDB, `.dt.tz_convert('America/New_York')` in pandas).
   `service_date` is already a local transit day.
5. `occupancy` has only two values (FEW_SEATS_AVAILABLE, FULL). Chart it as "% of pings FULL", not as levels.
6. `dist_mi` (stop_events) and `lookup/shapes.dist_mi` are **miles**. NJT's raw shapes file uses feet; it was converted here.
7. Counts per route depend on how many trips run; normalise (per trip, per arrival) before comparing routes.
8. This export covers **45 three-hour blocks**. Small samples for low-frequency routes and night
   hours: filter on `n` (e.g. n ≥ 100) before ranking.

## Known gaps in this export

- Collection starts at the first timestamp above, so the first hour of the day is missing.
- Stop events still in progress at the end of the export window (about the last hour) are not included.
- `trips.in_vp` is false for about 9 % of trips (no GPS ping matched them).
- `trips` and `stop_events` rows are written once each, when finished; a trip spanning the export edge may be absent.
- `speed_ms` is mostly null (NJT rarely sends speed).
- Planned schedule (`stop_times`) is not included: compare against `sched_ts` instead, which carries the
  scheduled time for every observed stop.

## Headline numbers (sanity check)

- Observed arrivals: **2,682,149** across 245 routes, 14,786 stops, 24,944 trips.
- On-time (-1 to +5 min): **54.3 %**; median delay **2.52 min**.
- Buses seen: 2,460; pings flagged FULL: 2.36 %.
- stop_events by gone_reason: stop_dropped 2,682,377, trip_dropped 239,551.

| hour (local) | arrivals | on-time % | median delay (min) |
|---|---|---|---|
| 00 | 41,039 | 53.3 | 2.63 |
| 01 | 21,173 | 57.5 | 1.98 |
| 02 | 9,274 | 57.6 | 1.47 |
| 03 | 7,939 | 63.0 | 0.85 |
| 04 | 19,383 | 72.6 | 0.83 |
| 05 | 82,499 | 74.4 | 1.17 |
| 06 | 160,055 | 68.4 | 0.9 |
| 07 | 214,717 | 62.3 | 1.53 |
| 08 | 200,979 | 54.2 | 2.97 |
| 09 | 159,910 | 56.6 | 2.05 |
| 10 | 141,800 | 59.2 | 1.67 |
| 11 | 140,768 | 56.3 | 1.92 |
| 12 | 142,934 | 55.1 | 2.65 |
| 13 | 143,340 | 53.9 | 2.75 |
| 14 | 141,775 | 52.0 | 3.13 |
| 15 | 145,808 | 49.4 | 3.37 |
| 16 | 157,626 | 46.5 | 3.62 |
| 17 | 163,352 | 41.0 | 4.82 |
| 18 | 160,724 | 39.6 | 5.2 |
| 19 | 121,042 | 47.5 | 3.62 |
| 20 | 91,772 | 52.3 | 2.27 |
| 21 | 84,905 | 54.9 | 2.7 |
| 22 | 72,037 | 56.8 | 2.68 |
| 23 | 57,298 | 54.7 | 2.77 |

## Ideas this data supports

- **Time**: on-time % and median delay by hour of day, as a line or as a heatmap of route × hour.
- **Space**: stop reliability map (stop lat/lon coloured by median delay), route lines from `route_lines`,
  bus GPS tracks from `vehicle_positions`.
- **Ranking / distribution**: worst and best routes, delay distribution histogram, delay growth along a
  route (`delay_by_distance`).
- **Events**: alerts per route and category vs route reliability (`alert_vs_reliability`); spikes of
  delay alerts around disruptions.
- **Prediction quality**: how wrong the 10-minute-ahead arrival prediction is, by hour (`prediction_accuracy`).

Source: NJ Transit developer API (GTFS-Realtime and GTFS static). Exported 2026-11-11 20:37 UTC.
