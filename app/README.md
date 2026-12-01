# NJ Transit bus reliability: Visual Analytics System

A static web app: plain HTML and ES modules, with no build step. It uses D3 7.9 and MapLibre GL 4.7 from jsDelivr, plus a Carto basemap.

## Run

```
cd "Capstone Data viz"
.venv/Scripts/python.exe scripts/build_data.py      # when a new export arrives
.venv/Scripts/python.exe scripts/validate_data.py
.venv/Scripts/python.exe scripts/serve.py          # serves app/ with caching off
```

Then open http://localhost:8550. It must be served over HTTP; opening `index.html` as a file won't load the data.
`scripts/serve.py` turns browser caching off, so a reload always picks up edits and rebuilt data. Python's plain `http.server` lets the browser keep stale CSS and JS.

## Shareable links and guided explorations

The current selection is kept in the page address, for example
`#route=156&dir=1&stretch=6.6-12.2&days=weekday&hours=15-18`.
Copy link (in the filter row) copies it. Routes and stops are stored by their NJ Transit ids, so links keep working after the data is rebuilt.
Parameters: `route`, `dir` (0/1), `stretch` (miles from-to along that direction), `stop`, `hours` (first-last hour, 0–23), `days` (weekday/weekend), `color` (ontime/late10/delay), `sort` (number), `view` (table).

"Start with a question", at the top of the page, holds three guided explorations. Their numbers are computed live from the loaded data, so they update when the data is rebuilt. See `../WALKTHROUGHS.md` for the write-up version.

## Views and how they link

All views read one shared selection: day type, hours, route and stop.

| View | Filtered by | Selecting in it sets |
|---|---|---|
| KPI tiles | everything | n/a |
| Map (stops colored by the metric) | day type, hours, route | **stop** (click a dot), **route** (click a line) |
| Heatmap (route × hour) | day type, stop | **hours** (drag the hour axis), **route** (click a row or cell) |
| Table (twin of the heatmap) | day type, stop / stretch, hours | **route** (click a row) |
| Along the route (delay by stop, in order) | day type, hours, route, direction | **stretch** (drag across it), **stop** (click a dot), **direction** |
| How late (delay-band histogram) | everything; compared with all routes for the same days and hours | n/a |
| Disruptions: timeline (hourly reliability, cancellations, delay alerts, detours), most-cancelled ranking, cancelled-trip list | route; days and hours dim or filter | **route** (click a cancellation, a single-route alert, a ranking row or a list row) |

A selected stop wins over a selected stretch. Both narrow the KPIs, the histogram and the heatmap (the heatmap then lists the routes serving those stops), and stops outside the stretch fade on the map.
With no route selected, "Along the route" shows all routes together by miles from each trip's first stop.

Hovering a route in the heatmap, on the map, or on a cancellation or alert highlights it on the map and in the heatmap. Hovering a stop on the map or on the profile rings it in both.
The heatmap shows all 24 hours, with the selected window drawn as a brush and other hours dimmed. The selected route is highlighted rather than filtered, so it can be compared with the rest.

## Files

- `js/data.js`: loads `data/`, decodes the binary cubes, and computes every aggregate (sums of delay-bin counts).
- `js/map.js`, `js/heatmap.js`, `js/profile.js`, `js/dist.js`, `js/disruptions.js`: the five views. `js/main.js`: state, filters, KPIs, table. `js/tooltip.js`: the shared tooltip.
- `css/style.css`: color tokens (reference palette; the 5-step sequential scale was checked with the dataviz validator in light and dark).
- `data/`: generated, see `data/README.md`.
