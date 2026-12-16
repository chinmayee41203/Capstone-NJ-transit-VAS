# NJ Transit Bus API: Data Baseline for the Capstone (FA550, Visual Analytics System)

Separate from the `njt-bus` sidecar. This folder is gitignored. The only shared pieces are the NJT developer login (`../.env`) and the API host.

All of this comes from a real pull on **2026-11-05 at 00:38 ET** (`scripts/explore.py`, raw output in `raw/`). That is after midnight, so live volume was low: about 200 active trips. Weekday peak should be several times larger.

---

## 1. TL;DR

| Question                          | Answer                                                                                                                                                                                                                                                                  |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What can we get?                  | 4 live feeds (trip delays/predictions, bus GPS + crowding, service alerts, departure boards) and 1 static schedule (every route, stop, trip, and stop time, plus route shapes).                                                                                         |
| How far back?                     | **The API has no history. Live feeds cover "now" only.** The static schedule covers a rolling window of about 2 weeks (this pull: 2026-10-29 to 2026-11-12).                                                                                                            |
| Long-term history from elsewhere? | Monthly systemwide bus OTP from NJT's performance download page, monthly ridership from FTA NTD, and archived old schedule versions from Transitland / Mobility Database. Per-trip delay history **does not exist publicly**. We have to collect it ourselves.          |
| So what?                          | Start collecting **now**. The proposal is due 11/11 and the check-in is about 3 weeks out, so starting today gives roughly 3–4 weeks of data at most. That is enough for time-of-day × weekday × route × stop patterns. It is not enough for seasonal or yearly trends. |
| Best join key                     | `trip_id` links live feeds to the static schedule (100% match in this pull). `route_id` and `stop_id` link to everything else. `internal_trip_number` links BUSDV2 to the schedule via `trips_internal.txt` (12/12 match).                                              |

---

## 2. Endpoints we can use (dev account)

Host: `https://pcsdata.njtransit.com/api/...`. Every call is a multipart-form POST with a `token` obtained from `authenticateUser`.

| API | Endpoint | Format | What it is | Size (this pull) |
|---|---|---|---|---|
| GTFSG2 | `getTripUpdates` | GTFS-RT protobuf | Per active trip: predicted arrival/departure **and scheduled time** at each remaining stop, plus delay in seconds | 609 KB, 208 trips, ~11k stop rows |
| GTFSG2 | `getVehiclePositions` | GTFS-RT protobuf | Per active bus: lat/lon, route, trip, occupancy, timestamp | 14 KB, 203 buses |
| GTFSG2 | `getAlerts` | GTFS-RT protobuf | Detours, cancellations, terminal messages (free text) | 7 KB, 28 alerts |
| GTFSG2 | `getGTFS` | zip of CSVs | Full static schedule | 49 MB zip (~180 MB unzipped) |
| BUSDV2 | `getBusRoutes` | JSON | 280 routes + names | |
| BUSDV2 | `getLocations` | JSON | 29 terminals/hubs | |
| BUSDV2 | `getBusDirectionsData` | JSON | 2 direction names per route | |
| BUSDV2 | `getStops` | JSON | Stops on route + direction (no lat/lon) | |
| BUSDV2 | `getStopName` | JSON | Stop number → name | |
| BUSDV2 | `getBusDV` | JSON | **Departure-vision board** for a stop: departure time, status, lane/gate, passload, vehicle | Empty at 00:38 for our stop |
| BUSDV2 | `getVehicleLocations` | JSON | Buses within a radius of a lat/lon: route, load, scheduled departure, `VehicleSecondsLate` | 60 rows, 12 unique buses (rows duplicated) |
| BUSDV2 | `getTripStops` | JSON | Stop list + times for one trip | |
| BUSDV2 | `getRouteTrips` | JSON | Trips for a terminal + route | |
| BUSDV2 | `getBusLocationsData` | JSON | Stops near a point | Returned 400 with blank lat/lon; needs real coords |

**Exists in the Swagger docs but is almost certainly off-limits:** `v3/api/Reports/getOnTimeReportsByRoute|ByLane|ByGarage`, `getDelayReasonsReport`, `getQuarterlyOTPReport`. These are **historical on-time reports with date ranges**, which is exactly what we'd want. They sit under NJT's internal staff console (`BUSConsole`), next to write endpoints like `departBus` and `cancelTrip`. I did **not** call them. A public developer login probably isn't authorized. If the history matters, the legitimate route is to email NJT developer support and ask for access or a data export.

---

## 3. Every field, scored and categorized

**Type legend:** Q = quantitative (numeric, can do math), C = categorical (nominal labels), O = ordinal (ordered categories), T = temporal, G = geographic, ID = key (join/count only), Text = free text.

**Usefulness** (1–5) means how much the field drives the *popular* transit visualizations: delay heatmaps, route/stop maps, distribution plots, time-series, and linked brushing. Fields are sorted by usefulness within each feed.

### 3a. Trip Updates (`getTripUpdates`): the core dataset

| Field | Type | Fill rate | Example | Use | Why it matters |
|---|---|---|---|---|---|
| `stopTimeUpdate[].arrival.delay` / `departure.delay` | Q (sec) | 80% of stop rows (rest `NO_DATA`) | `843`, `-74` | **5** | The headline metric. Lateness at every stop. Feeds heatmaps, histograms, and route-profile lines. |
| `stopTimeUpdate[].arrival.time` | T (epoch) | 80% | `1793858450` | **5** | Predicted or actual arrival. Snapshotted over time, the last value before the bus passes ≈ actual arrival. |
| `stopTimeUpdate[].arrival.scheduledTime` | T (epoch) | 80% | `1793858244` | **5** | Scheduled time is included, so delay can be recomputed without joining the schedule. |
| `stopTimeUpdate[].stopId` | ID / G via stops.txt | 100% | `18897` | **5** | Join to `stops.txt` → lat/lon/name. Key for maps. |
| `trip.tripId` | ID | 100% | `26814085` | **5** | Join to `trips.txt` → route, headsign, direction, shape. |
| `tripUpdate.delay` | Q (sec) | 100% | median 0, max 2526 | 4 | Single trip-level delay. Easier than stop-level. 65% were exactly 0, so it is probably a default and needs a validity check. |
| `stopTimeUpdate[].stopSequence` | O | 100% | 1–154 | 4 | Order along the route. X-axis for "delay grows along the route" charts. |
| `stopTimeUpdate[].scheduleRelationship` | C | 100% | `SCHEDULED`, `NO_DATA` | 3 | Data-quality flag. Also a coverage-gap visualization by itself. |
| `tripUpdate.timestamp` | T | 89% | | 3 | When the prediction was made. Needed for prediction-accuracy analysis. |
| `vehicle.label` | ID | 100% (often blank) | `25350` | 2 | Bus number. Links to vehicle positions. |
| `trip.scheduleRelationship` | C | 100% | always `SCHEDULED` | 1 | No `CANCELED` values seen. Cancellations only show up in alerts text. |
| `assignedStopId`, `departure.*` | = duplicates | | | 1 | Departure equals arrival here, so these carry no extra info. |

### 3b. Vehicle Positions (`getVehiclePositions`)

| Field | Type | Fill rate | Example | Use | Why |
|---|---|---|---|---|---|
| `position.latitude` / `longitude` | G / Q | 100% | `40.8381, -73.9725` | **5** | Live map, trajectories, speed by road segment (from consecutive pings). |
| `vehicle.timestamp` | T | 100% | | **5** | Time axis for trajectories. Two pings ÷ distance = speed. |
| `trip.routeId` | C (276 values) | 100% | `158` | **5** | Primary filter/facet in every view. |
| `trip.tripId` | ID | 100% | | 4 | Join to schedule and trip updates (133/208 overlapped this pull). |
| `occupancyStatus` | O | 97% | `FEW_SEATS_AVAILABLE` (195), `FULL` (3) | 3 | Crowding, but almost no variety at night. Needs a peak-hour check before we rely on it. |
| `trip.startTime` | T (HH:MM:SS, can be >24h) | 100% | `24:39:00` | 3 | Scheduled trip start. GTFS times past 24:00 belong to the previous service day. |
| `vehicle.id` / `label` | ID | 100% | `25350` | 2 | Fleet-level views ("how many buses are on the road"). |
| *(not provided)* `bearing`, `speed`, `currentStatus`, `stopId` | none | 0% | | none | Missing, so speed and heading must be derived from consecutive positions. |

### 3c. Alerts (`getAlerts`)

| Field | Type | Fill rate | Use | Notes |
|---|---|---|---|---|
| `informedEntity[].routeId` | C | 96% | 4 | Which routes are disrupted. Count per route per day gives a disruption index. |
| `descriptionText` | Text | 100% | 4 | Parseable: "detour", "will not operate due to operator availability" (= cancellation). Keyword tagging gives **cause categories** (C). |
| `activePeriod.start/end` | T | 100% | 3 | Alert duration. Lets alerts sit on a timeline next to delays. |
| `informedEntity[].stopId` | ID | some | 2 | Format `10067-Uptown` (stop + lane suffix), so the suffix must be stripped before joining. |
| `headerText` | Text/C | 100% | 2 | Route number or terminal name. |
| `id` | ID | 100% | 1 | Entries are duplicated (same id twice), so dedupe. Terminal IDs (`ATLC`, `HACK`) carry filler like "Have a nice day" and should be dropped. |

### 3d. BUSDV2 (departure boards, vehicle radius)

| Field | Type | Use | Notes |
|---|---|---|---|
| `getVehicleLocations.VehicleSecondsLate` | Q | 4 *(if it fills)* | Was **null for all rows** in this pull. Recheck at peak. |
| `getBusDV.departurestatus` / `remarks` | C/Text | 4 | e.g. "DELAYED", "BOARDING", "CANCELLED". This is the only explicit status/cancellation field. Needs a daytime pull to see real values. |
| `getBusDV.lanegate` | C | 3 | Terminal gates (Port Authority etc.). Supports a gate-usage visualization. |
| `getBusDV.passload` / `VehiclePassengerLoad` | O | 3 | Crowding. Only `HALF_EMPTY` seen so far. |
| `VehicleLat/Long`, `VehicleRoute`, `VehicleScheduledDeparture` | G/C/T | 2 | Mostly duplicates GTFS-RT. Date oddity: showed `11/6/2026 12:40 AM` at 00:38 on 11/5. |
| `VehicleDistanceMiles` | Q | 1 | Not miles. Values like 448 and 4214 for buses about 1 mile from the point, so probably feet. Unreliable. |
| `getBusRoutes`, `getLocations`, `getBusDirectionsData` | C lookups | 2 | Friendly names for route and terminal dropdowns. |

### 3e. Static GTFS (`getGTFS`): dimensions/lookups

| File | Rows | Key fields | Type | Use | Role |
|---|---|---|---|---|---|
| `stops.txt` | 17,000 | `stop_id`, `stop_name`, `stop_lat/lon`, `parent_station` | ID, G | **5** | Puts every delay on a map. |
| `trips.txt` | 35,128 | `trip_id`, `route_id`, `trip_headsign`, `direction_id`, `service_id`, `shape_id`, `block_id` | ID, C | **5** | Bridge from RT `trip_id` to route/direction/headsign. `block_id` (100% filled) allows "late bus → next trip on same block is late" chains. |
| `stop_times.txt` | 1.8M | `arrival_time`, `stop_sequence`, `shape_dist_traveled`, `timepoint` | T, O, Q | **5** | Scheduled times. Supplies the **denominator** for "% of trips late" and "scheduled vs observed headway". |
| `routes.txt` | 276 | `route_id`, `route_long_name`, `route_type` (273 bus + 3 light-rail) | C | 4 | Labels. `route_color` is empty, so we pick our own palette. |
| `shapes.txt` | 1.65M pts | `shape_id`, lat/lon, `shape_dist_traveled` | G | 4 | Route lines for the map. Segment-level delay coloring. |
| `calendar.txt` | 147 | `service_id`, weekday flags, start/end | T/C | 3 | Weekday vs weekend vs special service. Window is **2 weeks only**. |
| `trips_internal.txt` | 35,128 | `trip_id` ↔ `internal_trip_number` | ID | 2 | Joins BUSDV2 to GTFS. |
| `calendar_dates.txt` | 0 | | | 0 | Empty. No holiday exceptions published. |
| `agency.txt` | 1 | | | 0 | |

### 3f. Derived fields (computed by us, often the most valuable)

| Derived | Type | From | Use |
|---|---|---|---|
| **Actual arrival per trip-stop** | T | last `arrival.time` before the bus passes / stop drops out of TU | 5 |
| **On-time flag** (NJT's standard: ≤ 5 min late; check NJT's exact definition) | C (binary) | delay | 5 |
| Hour-of-day, weekday, peak/off-peak | O/C | timestamps | 5 |
| Observed headway & bunching (gap between consecutive buses at a stop) | Q | actual arrivals | 4 |
| Speed per road segment | Q | consecutive VP pings + shapes | 4 |
| Delay growth along route (Δdelay per stop) | Q | stop_sequence + delay | 4 |
| Prediction error (predicted at T−10 min vs actual) | Q | TU snapshots over time | 3 |
| Municipality / county of stop | C (G) | point-in-polygon on stop lat/lon with NJ municipal boundaries (NJGIN open data) | 3 |
| Disruption cause category | C | alert text keywords | 3 |
| Missing-trip rate (scheduled but never seen in RT) | Q | stop_times − observed | 3 |

---

## 4. Summary ranking for typical visual-analytics views

| Rank | Variable | Type | Typical views it powers |
|---|---|---|---|
| 1 | Delay (sec) per trip-stop | Q | Heatmap (hour × route), histogram/box plot, route profile line |
| 2 | Time (hour, weekday, date) | T/O | Time-series, calendar heatmap, brush/filter axis |
| 3 | Route | C (~276) | Facet/filter, ranked bar chart (worst routes) |
| 4 | Stop location (lat/lon) | G | Map (point/hex), linked selection |
| 5 | Stop sequence / distance along route | O/Q | Marey (time-distance) diagram, delay-growth line |
| 6 | Direction / headsign | C (2 per route) | Split views, small multiples |
| 7 | Headway / bunching (derived) | Q | Strip plot, gap distribution |
| 8 | Vehicle position trace | G+T | Animated map, segment speed coloring |
| 9 | Occupancy / passload | O | Stacked bar by hour (only if it varies at peak) |
| 10 | Alerts (cause, route, duration) | C/Text/T | Event annotations on time-series, disruption timeline |
| 11 | Terminal gate / lane | C | Gate-usage chart (Port Authority-specific) |
| 12 | Vehicle ID / block | ID | Fleet utilization, delay-propagation chains |

**Fit for a Visual Analytics System:** the rubric asks for "connected views that support exploration". This data maps naturally onto 4 linked views: **map (stops/segments) ↔ hour×route heatmap ↔ delay distribution ↔ route profile (delay by stop sequence)**. Brushing in one view filters the others.

---

## 5. History: what exists outside our collector

| Source | Granularity | Range | Join | Good for |
|---|---|---|---|---|
| NJT performance download ([njtransit.com/performance-data-download](https://www.njtransit.com/performance-data-download)) | **Monthly, systemwide** bus OTP: Year, Month, %, Trips, Lates | Multiple years (check exact start) | year-month | Context line ("this month vs history"). Also a validation check that our computed OTP is near NJT's. |
| FTA NTD Complete Monthly Ridership ([data.gov](https://catalog.data.gov/dataset/complete-monthly-ridership-with-adjustments-and-estimates), dataset `8bui-9xvu`) | Monthly by agency × mode (MB, CB) | 2002– | year-month | Ridership trend context. **Not** per route. |
| Transitland / Mobility Database static GTFS archives ([transit.land](https://www.transit.land/documentation/concepts/static-gtfs-feed-versions), [mobilitydatabase.org](https://mobilitydatabase.org)) | Old schedule versions | Years, depending on feed | route_id/stop_id (IDs can change between versions, so check) | Scheduled service changes over time (trips per route per year). No realtime. Transitland access terms are changing, so verify. |
| NJT internal OTP reports (`v3/Reports/*`) | Per route/lane/garage, date range | Unknown | route | Would be ideal, but staff-only. Ask NJT before using. |
| **Our own collector** | Per trip-stop, every 30–60 s | From the day we start | everything | The actual dataset. |

**Bottom line:** route- or stop-level delay history must be collected by us. Everything older is monthly and systemwide only.

---

## 6. Collection plan (proposed, not built yet)

**Do not double the API calls.** The running sidecar already pulls the **full systemwide** `getTripUpdates` and `getVehiclePositions` every 30 s. It filters down to one stop and throws away the rest. Two options:

| Option | Extra API calls | Touches njt-bus repo? | Notes |
|---|---|---|---|
| A. Sidecar writes raw feed bytes to a shared volume (opt-in env var, off by default) | **0** | Yes, a small opt-in hook | Most efficient. A separate capstone container parses the files. |
| B. Separate collector container, same `.env` creds | +2 calls/min (or fewer) | No | Fully separate. A second login is fine (this exploration ran while the sidecar stayed healthy). |

**Storage** (measured from this pull, scaled up for daytime):
- Raw TU at night: 609 KB → 123 KB zstd. Daytime is likely 3–8× that.
- Raw archive every 60 s ≈ **0.3–1 GB/day** zstd. Fine for 4 weeks on a local disk.
- Parsed, deduplicated "final observation per trip-stop" in Parquet ≈ **tens of MB/day**. This is what the capstone actually uses.
- Plus one `getGTFS` per week (schedule versions change).

**Recommended:** keep the raw archive (it allows reprocessing if we change the logic) **and** write a daily Parquet of `trip_id, route_id, direction, stop_id, stop_sequence, scheduled_ts, observed_ts, delay_s, occupancy, service_date`.

---

## 7. Known problems (for proposal section 4, "What do you expect to be hard?")

1. **No history.** Only ~3 weeks of data by the check-in, so no seasonality. Any claim about "trends" is limited to weeks.
2. **"Actual arrival" is inferred.** GTFS-RT gives predictions. We take the last prediction before the stop disappears from the feed. 20% of stop rows are `NO_DATA`.
3. **`tripUpdate.delay = 0` for 65% of trips.** Probably a default, not on-time. Stop-level delay needs validating against VP positions.
4. **Cancellations are only in free-text alerts** (`will not operate`). `trip.scheduleRelationship` never says `CANCELED`.
5. **Occupancy has almost no variance** (195/203 `FEW_SEATS_AVAILABLE` at night). A crowding view may be dead on arrival, so recheck at peak.
6. **Static schedule is a 2-week rolling window.** Old `trip_id`s disappear, so the schedule must be snapshotted weekly or late-November trips can't be joined.
7. **GTFS times > 24:00** (`24:39:00`) and service-day boundaries need care.
8. **Scale:** 1.8M stop_times, 1.65M shape points. The browser front end needs pre-aggregation (e.g. route × hour × stop cubes), not raw rows.
9. **BUSDV2 quirks:** duplicated rows, a `VehicleDistanceMiles` unit that doesn't match miles, null `VehicleSecondsLate`.

---

## 8. Open items to check at peak (weekday 7–9 AM / 5–7 PM)

- [ ] TU/VP volume and size at peak → confirm storage estimate
- [ ] Does `occupancyStatus` vary?
- [ ] Does `VehicleSecondsLate` fill?
- [ ] What values appear in `getBusDV` `departurestatus` / `remarks` at a busy stop or terminal?
- [ ] Download NJT monthly OTP file and check the start year
- [ ] Check Transitland for archived NJT bus GTFS versions

---

## Files here

```
capstone/
  DATA_BASELINE.md        this doc
  Capstone Proposal.pdf   assignment spec
  scripts/explore.py      one-shot read-only snapshot of every public feed
  raw/                    snapshot output (protobuf + decoded JSON, static zip, swagger specs)
  .venv/                  python env (requests, gtfs-realtime-bindings, pandas)
```

Sources: [NJT performance data download](https://www.njtransit.com/performance-data-download) · [NJT bus OTP](https://njtransit.com/performance) · [FTA NTD monthly ridership](https://catalog.data.gov/dataset/complete-monthly-ridership-with-adjustments-and-estimates) · [Transitland feed versions](https://www.transit.land/documentation/concepts/static-gtfs-feed-versions) · [Mobility Database](https://mobilitydatabase.org/feeds/gtfs/mdb-508) · [GTFS-Realtime-Capsule](https://awesome.ecosyste.ms/projects/github.com%2Ftsdataclinic%2Fgtfs-realtime-capsule) · NJT Swagger: `https://pcsdata.njtransit.com/swagger/index.html`
