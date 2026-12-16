# NJ Transit Bus Visual Analysis System

A Visual Analytics System for exploring how reliable NJ Transit buses are, built for the FA550 capstone on data recorded from NJ Transit's live bus feed.

**Live app:** https://nj-transit-vas-capstone.vercel.app/ (no install needed; works on a phone or a laptop).
**Plain-language guide:** https://nj-transit-vas-capstone.vercel.app/guide.html (what the project is for, what it found and how far to trust it, for someone new to it).

**Question:** at NJ Transit's big bus hubs, is lateness carried out of the terminal, or built up on the road? See [mayekarchinmayee_proposal.md](mayekarchinmayee_proposal.md).
**Reader:** the rush-hour commuter, who needs to decide when to be at the stop and how much buffer to leave.

**Data:** 22,392,505 observed bus arrivals, 258 routes, 16,725 stops, Nov 5 – Dec 13, 2026. I recorded them from NJ Transit's GTFS-Realtime feed every 30 seconds.

**Answer:** mostly **built up on the road**. In the morning rush 15–41% of late buses were already late leaving the hub. In the evening rush it's 27–45% at the four New Jersey hubs. Port Authority in the evening is the closest call: 48% over the whole week, which splits into 46% on weekdays (built up) and 66% on weekends (carried). The proposal's three tests, run on the final data, are in [TEST_PLAN.md](TEST_PLAN.md).

## Run it

```
cd web
npm install
npm run dev        # http://localhost:5173
npm run build      # static site in web/dist/
```

The app reads only the summary files in `web/public/data/` (about 11 MB), so Node is all you need.

## Pages

| Page | What it answers |
|---|---|
| **Hubs** (home page) | A map of the five hubs, each coloured by the evening-rush answer, with "Start with a question" beside it: four questions for the hub you pick, each answered from the data. **Late from the terminal, or on the road?:** the carried share before and after NJ Transit's Nov 19 feed change, weekdays and weekends, week by week, with the answer. **Plan my trip:** for each of five hubs, leaving or arriving, weekday or weekend, by hour: when to be at the stop, how much buffer to leave, delay by distance from the hub, and a route table. A link can open a chosen hub, direction, day and hour (`#/hubs?tab=plan&hub=jsq&dir=leave&hour=17`). |
| **Independent Analysis** | My own routes (87, 119, 126, 85, 88/88C, 2): a map of where the picked route goes, coloured by fare zone with the zones listed beside it, peak times, crowding, delay by hour, today's timetable, lateness into hubs, what happens when a bus vanishes, and a fare calculator (NJ Transit fares effective July 1, 2026). "Start with a question" answers four questions about these routes. |
| **All routes** | Five linked views: map, route × hour heatmap, delay along a route, delay distribution, and cancellations. Every view filters the others, and the selection is saved in the link. "Start with a question" shows guided questions for all of NJ or for one hub. |
| **Ask the data** | Type a question in plain words, e.g. "How late is the 119 in the evening rush?" or "How early should I be at Port Authority at 5 PM?". Fixed rules read the route, hub or stop, the days, the time and what's being asked, then work out the answer in the browser from the same data files: no AI model and no server. Each answer shows how the question was read, how the number was found, and a link to the view; broad questions ("what's the scenario on weekdays?") get an overview of the whole system; questions the data can't answer (weather, passenger counts, trains, live buses) get "I don't know" and how to find out; questions that aren't about buses get "that's out of my reach". |

## Rebuild the data

The raw exports (three `njt_bus_*` folders, about 1.1 GB) are downloaded from the collector's server and are too large for this repo. Put the export folders next to this README (each needs its `views.sql` and `parquet/`), then run:

```
python -m venv .venv
.venv/Scripts/python.exe -m pip install duckdb pandas pyarrow shapely numpy
.venv/Scripts/python.exe scripts/build_data.py          # All routes (merges every export found)
.venv/Scripts/python.exe scripts/validate_data.py       # checks the summaries against the export
.venv/Scripts/python.exe scripts/build_personal.py      # Independent Analysis
.venv/Scripts/python.exe scripts/build_personal_map.py  # route shapes and fare zones for its map
.venv/Scripts/python.exe scripts/carried_by_window.py   # Hubs: carried or built up
.venv/Scripts/python.exe scripts/build_hub_mode.py      # Hubs: Plan my trip
.venv/Scripts/python.exe scripts/check_gps_arrivals.py  # GPS check of arrival times
```

## Definitions

- **Arrival time:** the last prediction before a stop drops out of the feed. A GPS check found it about 20–30 s early, with 92–97% of arrivals within 2 minutes ([analysis/gps_check/gps_check.md](analysis/gps_check/gps_check.md)).
- **On time:** 1 minute early to 5 minutes late.
- **Hub:** every stop within 300 m of Port Authority, Journal Square, Hoboken, Newark Penn or Secaucus Junction. A bus **leaves** a hub when its route starts there.
- **Carried share:** of rush-hour trips that end more than 5 minutes late, the share that were already more than 5 minutes late when they left. Above 50% means carried; below means built up.
- **Nov 19 feed change:** until Nov 18 the feed left out each trip's first stop, so lateness at Port Authority could only be measured across the Lincoln Tunnel. From Nov 20 it is measured at the gate. Full log: [analysis/hubs/hubs_log.md](analysis/hubs/hubs_log.md).

## Repository

```
web/                  the app (React, Vite, Tailwind, shadcn/ui, D3, MapLibre)
web/public/data/      generated summaries the app loads
scripts/              data pipeline (DuckDB over the exports) and analysis scripts
analysis/             hub log, GPS check, results behind the Independent Analysis page
reference/            NJ Transit fare tables and route zones
DATA_BASELINE.md      first look at the API: endpoints and fields
WALKTHROUGHS.md       four guided explorations with links into the app
TEST_PLAN.md          the proposal's tests run on the final data, plus data and app checks
```

## Status and future scope

**Done:** data through Dec 13 loaded, rebuilt and validated; hub results re-checked with weekdays and weekends reported separately ([TEST_PLAN.md](TEST_PLAN.md)); `WALKTHROUGHS.md` rewritten for the new app. Added Dec 15 (Hubs page; details in `analysis/hubs/hubs_log.md`): leaving the hub vs the end of the trip; why weekends differ at Port Authority (the bus's previous trip); Jersey City Heights as a no-terminal control. Added Dec 16: guided questions on the Hubs and Independent Analysis pages, and the Ask the data page, checked against a pool of 623 test questions (`web/ask-test/`).

**Future scope**
1. **Live data:** the collector already runs on a server, so the next step is to pull its exports automatically and rebuild the summaries nightly with a scheduled job, so the deployed site updates itself instead of waiting for a manual download.
2. **A live panel:** a small server function that relays the feed, to show buses running now next to the history.
3. **Longer record:** keep collecting through winter, to separate seasonal patterns from these five weeks and to test weather effects (joining NOAA daily weather).
4. **Ask the data with an AI model:** Claude would read the question, while the numbers still come from the same calculations. Left out for now because it needs a server, an API key and a spending cap on a public site.
5. **A transit-advocate page:** the same data framed for people pushing for bus priority, for example the stretches where delay builds.
6. **Shareable links everywhere:** save every Hubs page selection in the link as you click (today only links that open a view carry it).

**Cut:** GPS fixed-point timing, replaced by the GPS check of arrival times. Once the Nov 19 feed change put the gate in the data, it was mostly unnecessary.

## Limitations

- About five weeks of data (Nov 5 – Dec 13), with Thanksgiving (Nov 26) on a holiday schedule. These are short-term patterns. Weekend samples at the New Jersey hubs are small.
- The collector runs on a public server, and I download its exports by hand and rebuild, so the app only shows data up to the last download (Dec 13). Any gap in the server's recording stays a gap here. The only long one is Nov 30, 9 PM to midnight, between two exports.
- Times at a terminal gate are less precise than times at stops on the road.
- Cancellations are only the ones NJ Transit announced in its alerts. Causes are shown only where NJ Transit gave one.
- This is an independent student project, not an NJ Transit product.
