# Data dictionary

Generated from the exported files. Types are Parquet/DuckDB types; timestamps are UTC instants (`TIMESTAMP WITH TIME ZONE`). Null % and ranges are measured on this export.

## stop_events  (2,921,928 rows)  `parquet/stop_events.parquet`

One row per trip x stop x scheduled time: the life of one predicted arrival, from first sighting in the feed until the bus passed the stop. **Main fact table for delay / on-time / reliability.**

| column | type | null % | distinct≈ | range / values / example | meaning |
|---|---|---|---|---|---|
| `service_date` | DATE | 0.0 | 7 | 2026-11-05 … 2026-11-11 | Transit service day (local). Trips running after midnight belong to the previous day. |
| `trip_id` | VARCHAR | 0.0 | 27,435 | 26879269 | NJT trip id (join to trips, lookup/gtfs_trips). |
| `route_id` | VARCHAR | 0.0 | 209 | 1 | Route id (join lookup/routes for names/colours). |
| `direction_id` | TINYINT | 0.0 | 2 | 0 … 1 | 0/1 direction of travel (from the static schedule). |
| `headsign` | VARCHAR | 0.0 | 1,041 | 1 NEWARK IVY HILL | Destination text shown on the bus. |
| `stop_id` | VARCHAR | 0.0 | 12,983 | 19204 | Stop id (join lookup/stops). |
| `stop_name` | VARCHAR | 0.0 | 9,354 | MARKET ST AT WASHINGTON ST | Stop name (from static schedule). |
| `stop_lat` | FLOAT | 0.0 | 13,455 | 38.934539794921875 … 41.25481033325195 | Stop latitude (WGS84). |
| `stop_lon` | FLOAT | 0.0 | 15,001 | -75.5209732055664 … -73.95133209228516 | Stop longitude (WGS84). |
| `stop_sequence` | SMALLINT | 0.0 | 158 | 1 … 154 | Order of this stop within the trip. |
| `dist_mi` | FLOAT | 0.0 | 24,951 | 0.0 … 199.29200744628906 | Miles along the route from the first stop (static shape_dist_traveled; verified as miles). |
| `sched_ts` | TIMESTAMP WITH TIME ZONE | 0.0 | 404,038 | 2026-11-05 21:46:11-05:00 … 2026-11-11 14:44:00-05:00 | Scheduled arrival time (UTC instant). |
| `first_pred_ts` | TIMESTAMP WITH TIME ZONE | 0.0 | 424,290 | 2026-11-05 21:57:44-05:00 … 2026-11-11 14:45:49-05:00 | First predicted arrival we observed. |
| `pred_10m_ts` | TIMESTAMP WITH TIME ZONE | 0.6 | 400,176 | 2026-11-06 00:07:38-05:00 … 2026-11-11 14:42:09-05:00 | Last prediction made at least 10 minutes before the arrival (for prediction-accuracy views). |
| `pred_10m_made_at` | TIMESTAMP WITH TIME ZONE | 0.6 | 17,292 | 2026-11-05 23:57:36.120000-05:00 … 2026-11-11 14:32:08.052000-05:00 | When pred_10m_ts was published. |
| `last_pred_ts` | TIMESTAMP WITH TIME ZONE | 0.0 | 420,718 | 2026-11-05 21:57:44-05:00 … 2026-11-11 14:39:54-05:00 | Final prediction before the stop left the feed (best real-time estimate). |
| `last_delay_s` | INTEGER | 0.0 | 6,168 | -38599 … 16149 | Final reported delay in seconds (+ late, - early). |
| `arrival_est_ts` | TIMESTAMP WITH TIME ZONE | 8.2 | 417,093 | 2026-11-05 21:57:44-05:00 … 2026-11-11 14:39:54-05:00 | Estimated actual arrival = min(last_pred_ts, gone_at). Set only when gone_reason = stop_dropped. |
| `delay_est_s` | INTEGER | 8.2 | 5,725 | -38599 … 16149 | arrival_est_ts - sched_ts in seconds. **Use this for delay / on-time charts.** |
| `delay_valid` | BOOLEAN | 0.0 | 2 | True (2,921,683), False (245) | False for the rare rows with |delay| > 3 h (garbage schedule times in the feed). Filter on it. |
| `first_seen` | TIMESTAMP WITH TIME ZONE | 0.0 | 17,194 | 2026-11-05 23:57:36.120000-05:00 … 2026-11-11 14:09:38.052000-05:00 | First fetch that contained this stop prediction. |
| `last_seen` | TIMESTAMP WITH TIME ZONE | 0.0 | 16,536 | 2026-11-05 23:57:36.120000-05:00 … 2026-11-11 14:44:08.052000-05:00 | Last fetch that contained it. |
| `n_obs` | INTEGER | 0.0 | 582 | 1 … 886 | Number of 30-second snapshots it appeared in. |
| `gone_at` | TIMESTAMP WITH TIME ZONE | 0.0 | 16,719 | 2026-11-05 23:58:06.120000-05:00 … 2026-11-11 14:44:38.052000-05:00 | First fetch where it was absent. |
| `gone_reason` | VARCHAR | 0.0 | 2 | stop_dropped (2,682,377), trip_dropped (239,551) | stop_dropped = bus passed the stop (NJT removes passed stops) -> arrival is observed; trip_dropped = whole trip left the feed (end of trip / cancelled; arrival not observed); stale = not seen for 2 h; gap = collector outage. |
| `vehicle_label` | VARCHAR | 0.2 | 2,311 | 6366 | Bus label serving the trip when known. |

## trips  (62,477 rows)  `parquet/trips.parquet`

One row per trip run (service_date, trip_id): route, vehicle, delay range, how long it was tracked.

| column | type | null % | distinct≈ | range / values / example | meaning |
|---|---|---|---|---|---|
| `service_date` | DATE | 0.0 | 7 | 2026-11-05 … 2026-11-11 | Transit service day (local). |
| `trip_id` | VARCHAR | 0.0 | 29,509 | 26720630 | NJT trip id. |
| `route_id` | VARCHAR | 0.0 | 216 | 1 | Route id. |
| `direction_id` | TINYINT | 0.0 | 2 | 0 … 1 | 0/1 direction. |
| `headsign` | VARCHAR | 0.0 | 1,122 | 1 EUCLID AVE VIA CHAPEL ST | Destination text. |
| `shape_id` | VARCHAR | 0.0 | 1,593 | 1-9 | Route geometry id (lookup/shapes). |
| `block_id` | VARCHAR | 0.0 | 4,288 | 001HL060 | Vehicle block (a bus's chain of trips) from the static schedule. |
| `service_id` | VARCHAR | 0.0 | 115 | HILTON-606-WeekDay | Static schedule calendar id. |
| `vehicle_id` | VARCHAR | 7.9 | 2,311 | 6377 | Bus id from vehicle positions, when matched. |
| `start_time` | VARCHAR | 8.2 | 1,459 | 24:20:00 | Scheduled trip start (HH:MM:SS, may exceed 24:00 for after-midnight trips). |
| `first_seen` | TIMESTAMP WITH TIME ZONE | 0.0 | 8,626 | 2026-11-05 23:57:36.120000-05:00 … 2026-11-11 14:05:38.052000-05:00 | First fetch with this trip. |
| `last_seen` | TIMESTAMP WITH TIME ZONE | 0.0 | 13,522 | 2026-11-05 23:57:36.120000-05:00 … 2026-11-11 14:44:08.052000-05:00 | Last fetch with this trip. |
| `n_obs` | INTEGER | 0.0 | 706 | 1 … 1407 | Snapshots the trip appeared in. |
| `delay_last_s` | INTEGER | 0.0 | 3,643 | -347 … 7143 | Trip-level delay field at the end. **Unreliable (often 0); prefer stop_events.delay_est_s.** |
| `delay_min_s` | INTEGER | 0.0 | 1,242 | -838 … 4231 | Minimum trip-level delay seen. |
| `delay_max_s` | INTEGER | 0.0 | 3,369 | -88 … 7143 | Maximum trip-level delay seen. |
| `n_stops_first` | SMALLINT | 0.0 | 148 | 1 … 154 | Number of upcoming stops when first seen. |
| `n_stops_last` | SMALLINT | 0.0 | 139 | 0 … 154 | Upcoming stops when last seen. |
| `n_nodata_last` | SMALLINT | 0.0 | 87 | 0 … 135 | Stops with NO_DATA status when last seen. |
| `in_vp` | BOOLEAN | 0.0 | 2 | True (57,326), False (5,151) | Trip was also seen in the vehicle positions feed (has GPS). |
| `gone_at` | TIMESTAMP WITH TIME ZONE | 0.0 | 14,884 | 2026-11-05 23:58:06.120000-05:00 … 2026-11-11 14:44:38.052000-05:00 | First fetch where the trip was absent. |
| `gone_reason` | VARCHAR | 0.0 | 1 | trip_dropped (62,477) | trip_dropped, stale or gap. |

## vehicle_positions  (11,343,096 rows)  `parquet/vehicle_positions.parquet`

One row per new GPS ping per bus (deduplicated; buses report roughly every 30-60 s).

| column | type | null % | distinct≈ | range / values / example | meaning |
|---|---|---|---|---|---|
| `vehicle_ts` | TIMESTAMP WITH TIME ZONE | 0.0 | 75,753 | 2026-11-05 23:59:52-05:00 … 2026-11-11 14:59:46-05:00 | Time the bus reported the position. |
| `fetch_ts` | TIMESTAMP WITH TIME ZONE | 0.0 | 22,041 | 2026-11-06 00:00:04.119000-05:00 … 2026-11-11 14:59:56.022000-05:00 | Time we fetched it. |
| `vehicle_id` | VARCHAR | 0.0 | 2,347 | 1 | Bus id. |
| `trip_id` | VARCHAR | 0.0 | 37,702 | 26919462 | Trip being served (may be null between trips). |
| `route_id` | VARCHAR | 0.0 | 222 | 712 | Route id. |
| `direction_id` | TINYINT | 0.0 | 2 | 0 … 1 | 0/1 direction. |
| `shape_id` | VARCHAR | 0.0 | 1,860 | 712-8 | Route geometry id. |
| `start_time` | VARCHAR | 0.0 | 1,500 | 05:35:00 | Trip scheduled start. |
| `start_date` | VARCHAR | 100.0 | 0 | None (11,343,096) | Trip start date YYYYMMDD. |
| `lat` | FLOAT | 0.0 | 173,256 | 38.93299865722656 … 41.25638961791992 | Latitude. |
| `lon` | FLOAT | 0.0 | 158,263 | -75.52198028564453 … -73.56244659423828 | Longitude. |
| `bearing` | FLOAT | 100.0 | 0 | None … None | Heading in degrees. |
| `speed_ms` | FLOAT | 100.0 | 0 | None … None | Speed in metres/second (often null). |
| `occupancy` | VARCHAR | 2.4 | 3 | FEW_SEATS_AVAILABLE (10,814,529), None (266,765), FULL (261,756), EMPTY (46) | Crowding: only FEW_SEATS_AVAILABLE or FULL ever appear. FULL is ~1-4 % of pings, mostly at rush hours. Treat as a binary 'full' flag. |
| `current_status` | VARCHAR | 100.0 | 0 | None (11,343,096) | IN_TRANSIT_TO / STOPPED_AT relative to stop_id. |
| `stop_id` | VARCHAR | 100.0 | 0 | None (11,343,096) | Next/current stop. |

## alerts  (1,220 rows)  `parquet/alerts.parquet`

One row per distinct service alert content (re-published alerts are merged by content_hash).

| column | type | null % | distinct≈ | range / values / example | meaning |
|---|---|---|---|---|---|
| `alert_id` | VARCHAR | 0.0 | 480 | ATLC | NJT alert id. |
| `content_hash` | VARCHAR | 0.0 | 1,293 | ab7d20b50464cff2 | Hash of the alert content (dedup key). |
| `category` | VARCHAR | 0.0 | 5 | delay (637), other (376), cancellation (103), detour (100), terminal_message (4) | Derived from text: cancellation / detour / delay / terminal_message / other. |
| `header` | VARCHAR | 0.0 | 132 | Atlantic City | Alert headline. |
| `description` | VARCHAR | 0.0 | 231 | Te s | Alert body text. |
| `route_ids` | VARCHAR[] | 0.0 | 129 | [] | Routes affected (list; ';'-joined in CSV). |
| `stop_ids` | VARCHAR[] | 0.0 | 5 | ['10067-..', '10067-Uptown', '10090-..', '10090-Dowbeach', ' | Stops affected (list). |
| `agency_wide` | BOOLEAN | 0.0 | 2 | False (1,216), True (4) | Applies to the whole agency. |
| `cause` | VARCHAR | 100.0 | 0 | None (1,220) | GTFS-RT cause enum. |
| `effect` | VARCHAR | 100.0 | 0 | None (1,220) | GTFS-RT effect enum. |
| `active_start` | TIMESTAMP WITH TIME ZONE | 0.0 | 10 | 2026-11-05 00:00:00-05:00 … 2026-11-11 12:03:48-05:00 | Published active-from time. |
| `active_end` | TIMESTAMP WITH TIME ZONE | 0.0 | 9 | 2026-11-06 00:00:00-05:00 … 2026-11-12 12:03:48-05:00 | Published active-until time. |
| `first_seen` | TIMESTAMP WITH TIME ZONE | 0.0 | 167 | 2026-11-06 00:02:38.120000-05:00 … 2026-11-11 14:33:59.646000-05:00 | First fetch it appeared in. |
| `last_seen` | TIMESTAMP WITH TIME ZONE | 0.0 | 111 | 2026-11-06 02:13:59.646000-05:00 … 2026-11-11 14:58:59.646000-05:00 | Last fetch it appeared in. |
| `n_obs` | INTEGER | 0.0 | 93 | 1 … 1621 | Number of 5-minute snapshots it appeared in. |

## snapshots  (34,002 rows)  `parquet/snapshots.parquet`

One row per API response archived (collection audit trail: cadence, size, gaps).

| column | type | null % | distinct≈ | range / values / example | meaning |
|---|---|---|---|---|---|
| `feed` | VARCHAR | 0.0 | 3 | trip_updates (16,196), vehicle_positions (16,185), alerts (1,621) | trip_updates / vehicle_positions / alerts. |
| `fetch_ts` | TIMESTAMP WITH TIME ZONE | 0.0 | 39,556 | 2026-11-06 00:00:04.119000-05:00 … 2026-11-11 14:59:56.022000-05:00 | When we fetched. |
| `feed_ts` | TIMESTAMP WITH TIME ZONE | 0.0 | 34,627 | 2026-11-05 23:59:50-05:00 … 2026-11-11 14:59:46-05:00 | Feed header timestamp from NJT. |
| `bytes` | INTEGER | 0.0 | 25,838 | 1211 … 4389444 | Response size. |
| `n_entities` | INTEGER | 0.0 | 2,178 | 4 … 1879 | Entities in the response. |

## Lookup tables (static schedule)

### routes  (276 rows)  `lookup/routes.parquet`, `lookup/routes.csv`

Static schedule routes: route_id, short/long name, type, colour (hex without #).

| column | type | null % | example |
|---|---|---|---|
| `route_id` | VARCHAR | 0.0 | 1 |
| `agency_id` | VARCHAR | 0.0 | NJB (276) |
| `route_short_name` | VARCHAR | 0.0 | 1 |
| `route_long_name` | VARCHAR | 0.0 | Newark |
| `route_type` | INTEGER | 0.0 | 0 … 3 |
| `route_color` | VARCHAR | 100.0 | None (276) |

### stops  (17,000 rows)  `lookup/stops.parquet`, `lookup/stops.csv`

Static schedule stops: id, code, name, lat/lon.

| column | type | null % | example |
|---|---|---|---|
| `stop_id` | VARCHAR | 0.0 | 10001 |
| `stop_code` | VARCHAR | 0.5 | 10001 |
| `stop_name` | VARCHAR | 0.0 | NEW RD AT DELAWARE AVE |
| `stop_lat` | DOUBLE | 0.0 | 38.93454000000001 … 41.25481000000001 |
| `stop_lon` | DOUBLE | 0.0 | -75.52097 … -73.93914000000001 |

### shapes  (1,647,801 rows)  `lookup/shapes.parquet`

Route geometry points per shape_id, ordered by shape_pt_sequence. `dist_mi` was converted from NJT's shapes.txt, which is in **feet** (stop_times / stop_events.dist_mi are miles).

| column | type | null % | example |
|---|---|---|---|
| `shape_id` | VARCHAR | 0.0 | 1-10 |
| `shape_pt_sequence` | INTEGER | 0.0 | 1 … 5511 |
| `shape_pt_lat` | DOUBLE | 0.0 | 38.9330500002699 … 41.2562400009875 |
| `shape_pt_lon` | DOUBLE | 0.0 | -75.5212100000086 … -73.9390599999931 |
| `dist_mi` | DOUBLE | 0.0 | 0.0 … 199.3255 |

### gtfs_trips  (36,336 rows)  `lookup/gtfs_trips.parquet`, `lookup/gtfs_trips.csv`

Static schedule trips: trip_id -> route_id, service_id, headsign, direction_id, block_id, shape_id.

| column | type | null % | example |
|---|---|---|---|
| `trip_id` | VARCHAR | 0.0 | 26698624 |
| `route_id` | VARCHAR | 0.0 | AC1 |
| `service_id` | VARCHAR | 0.0 | AC RAIL-605-Saturday |
| `trip_headsign` | VARCHAR | 0.0 | AC1 AC RAIL TERMINAL -Free Fare |
| `direction_id` | INTEGER | 0.0 | 0 … 1 |
| `block_id` | VARCHAR | 0.0 | 1 |
| `shape_id` | VARCHAR | 0.0 | 511-20 |

### agency  (1 rows)  `lookup/agency.parquet`, `lookup/agency.csv`

Agency info.

| column | type | null % | example |
|---|---|---|---|
| `agency_id` | VARCHAR | 0.0 | NJB (1) |
| `agency_name` | VARCHAR | 0.0 | NJ TRANSIT BUS (1) |
| `agency_url` | VARCHAR | 0.0 | http://www.njtransit.com/ (1) |
| `agency_timezone` | VARCHAR | 0.0 | America/New_York (1) |
| `agency_lang` | VARCHAR | 0.0 | en (1) |
| `agency_phone` | VARCHAR | 100.0 | None (1) |
