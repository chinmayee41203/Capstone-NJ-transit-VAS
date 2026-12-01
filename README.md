# How reliable is my bus? NJ Transit bus Visual Analytics System

A linked-view web app for exploring how reliable NJ Transit buses are: where, when, along which stretch of a route, how late, and which trips get cancelled. It's the capstone project for the Visual Analytics System track. The research question is in [mayekarchinmayee_proposal.md](mayekarchinmayee_proposal.md).

Built on 2.68 million observed bus arrivals (245 routes, 14,786 stops) recorded from NJ Transit's real-time feed between Nov 6 and Nov 11, 2026.

## Run it

```
python -m venv .venv
.venv/Scripts/python.exe -m pip install duckdb pandas pyarrow shapely numpy
.venv/Scripts/python.exe scripts/serve.py          # http://localhost:8550
```

The app's data (`app/data/`, 5.5 MB) is committed, so you only need the server to look at it. Use `scripts/serve.py`, not `python -m http.server`: it turns browser caching off.

## The five linked views

| View | What it answers | Selecting in it sets |
|---|---|---|
| **Where** (map) | Which stops are unreliable? | a stop, or a route |
| **When** (route × hour heatmap) | At what time of day? | an hour window, or a route |
| **Along the route** | Where on the route does delay build up? | a stretch of stops, a stop, the direction |
| **How late** (delay distribution) | How bad is it, compared with all routes? | n/a (it follows the selection) |
| **Disruptions** (timeline) | Which trips get cancelled, and when? | a route |

Every view reads one shared selection, and the selection is saved in the page address, so any view can be shared as a link. **Start with a question**, at the top of the page, has three guided explorations. [WALKTHROUGHS.md](WALKTHROUGHS.md) is the write-up version with the findings.

## How the data gets into the app

The app never reads the raw data. Each step turns the previous one into something smaller:

```
NJ Transit GTFS-Realtime API        live only, no history
        │  collector (separate project): polls every 30 s, archives each response
        ▼
Raw snapshots                       protobuf files, about 0.3–1 GB per day
        │  export step (in the collector project)
        ▼
Export folder  njt_bus_<from>_<to>/ parquet tables, 163 MB for Nov 6–11  ← not in this repo
        │  scripts/build_data.py: DuckDB reads the parquet, keeps observed arrivals,
        │  sums them into summary tables
        ▼
app/data/                           5.5 MB of summaries + lookups  ← committed
        │  the browser loads these and adds up the rows that match the selection
        ▼
Web app (app/)
```

- **What "observed arrival" means.** NJ Transit removes a stop from the feed once the bus passes it. The export follows each predicted arrival until it disappears, and takes the last prediction as the actual arrival time. Delay = that time minus the scheduled time.
- **What build_data.py keeps.** Only rows with an observed arrival and a plausible delay (the export's `arrivals` view). It sorts each delay into 11 bands and counts arrivals per route × direction × stop × hour × weekday/weekend (609k rows), and per route × direction × date × hour (31k rows) for the timeline. It also parses NJ Transit's alert text into cancellations with a route and departure time.
- **Why counts per band.** Counts can be added up. Whatever you select (a route, a stretch, 5–8 PM on weekdays), the browser adds the matching rows and gets the exact on-time share and share more than 10 min late. Typical delay and the 9-in-10 buffer are interpolated within bands, so the app labels them approximate.
- **It's checked.** `scripts/validate_data.py` decodes the summaries the same way the browser does and confirms they reproduce the export's own totals: 2,682,149 arrivals, 54.28% on time, every route's count and on-time share.

To rebuild `app/data/` from a newer export, put the export folder next to this README and run:

```
.venv/Scripts/python.exe scripts/build_data.py      # picks the newest njt_bus_* folder
.venv/Scripts/python.exe scripts/validate_data.py
```

## Repository layout

```
mayekarchinmayee_proposal.md   capstone proposal: question, data, artifact, risks
DATA_BASELINE.md               first look at the API: endpoints, every field scored, collection plan
njt_bus_2026-11-06_2026-11-11/ export documentation only: README, DATA_DICTIONARY, MANIFEST, views.sql
scripts/
  profile_coverage.py          collection gaps, daily volume, data-quality checks
  build_data.py                export → app/data
  validate_data.py             checks app/data against the export
  serve.py                     local server with caching off
app/
  index.html, css/, js/        the web app (D3 7.9, MapLibre GL 4.7, no build step)
  data/                        generated summaries (see app/data/README.md)
WALKTHROUGHS.md                three explorations with their findings
```

More detail: [app/README.md](app/README.md) (views and how they link, link format) and [app/data/README.md](app/data/README.md) (the data files and their definitions).

## Limitations

- Five full days of data (Nov 6–10) and one weekend, so these are short-term patterns, not seasonal trends.
- Arrival times are inferred from the feed, and the first stops of a trip are often missing.
- Cancellations are only those NJ Transit announced in its alerts.
- On time is defined here as 1 minute early to 5 minutes late. NJ Transit's official definition may differ.
