# Exploration walkthroughs

Three explorations through the NJ Transit bus Visual Analytics System. Each one shows a finding that only comes out by **moving between linked views**: a selection made in one view narrows, recolors or highlights the others.

- Data: NJ Transit real-time bus feed, export `njt_bus_2026-11-06_2026-11-11`: 2.68M observed arrivals, 245 routes, 5 full days (Fri Nov 6 to Tue Nov 10) plus partial Thu Nov 5 and Wed Nov 11.
- On time means 1 minute early to 5 minutes late. "More than 10 min late" and the buffer (the delay 9 in 10 arrivals beat) are as defined in the app.
- Each link opens the exact view when the app is running locally (`.venv/Scripts/python.exe scripts/serve.py`). Once the app is hosted, swap `http://localhost:8550/` for the hosted address.
- The same three explorations are on the page under **Start with a question**. There, the numbers are computed live, so they update when newer data is loaded. The numbers below are from the Nov 6–11 export.

---

## 1. When is the bus least reliable?

**Finding.** The weekday evening rush is much worse than the morning rush, and the routes that collapse in the evening are mostly express routes to and from New York.

| Weekdays | On time | More than 10 min late | Buffer (9 in 10 within) |
|---|---|---|---|
| 7–10 AM | 57% | 11% | 11 min |
| 5–8 PM | **40%** | **29%** | **22 min** |

Worst busy routes from 5 to 8 PM (at least 1,500 arrivals): **177** Harrington Park–New York Express 17% on time (71% in the morning), **119** Bayonne–Jersey City–New York 17%, **409** Trenton–Philadelphia 21%, **114** Bridgewater–New York 22%, **87** Jersey City–Hoboken 24%. The biggest morning-to-evening drops are 177, 139, 119, 114 and 113, all New York routes.

**How the linked views get you there**
1. **Filter row → Weekdays.**
2. **When (heatmap):** drag 5 PM to 8 PM on the hour axis. The KPI tiles, the map colors and the histogram all switch to that window. The histogram's bars shift right of the all-day comparison ticks.
3. **When:** with "Worst first", the top rows are now the worst evening routes. The ranking is computed inside the brushed window, not over the whole day.
4. **Click route 177.** The map zooms to its line, and "Along the route" shows delay at every stop, already about 10 minutes at its first rated stops in New Jersey.

[Open this view](http://localhost:8550/#days=weekday&hours=17-19&route=177)

**Why linking matters:** a single all-day chart ranks routes by their average. The evening collapse of route 177 (71% → 17%) only appears when the time brush re-ranks the heatmap.

---

## 2. Where along a route does the delay build up?

**Finding.** On the busiest routes into Port Authority, most of the delay is added in the last few miles, on the approach to the terminal, and that same stretch is shared by many routes.

- **Route 156** toward Port Authority: typical delay is **3 min** at Bergenline Ave & 80th St (mile 6.6) and **16 min** at Port Authority (mile 12.1), only 5.5 miles later.
- On that 27-stop stretch on weekdays between 3 and 7 PM: **16% on time, 63% more than 10 min late, buffer of 32 min**. Route 156 as a whole: 51% on time.
- Routes **158** (5 → 16 min) and **159** (4 → 13 min) climb the same way on the same approach. Fourteen other routes run on the stretch (each with at least 200 weekday arrivals): 159, 158, 181, 126, 166, 128, 86, 165, 190, 163, 139 and more.
- The Disruptions panel's delay alerts point the same way: NJ Transit repeatedly posts "up to 15-minute delays" for service into and out of Port Authority because of Lincoln Tunnel and Route 495 traffic.

**How the linked views get you there**
1. **Select route 156** (Route box, or click its row in the heatmap).
2. **Along the route:** choose "To Port Authority Bus Terminal". The line is flat for 6 miles, then climbs.
3. **Along the route:** drag across the climbing part. That sets a **stretch**: the KPIs and histogram narrow to those stops, stops outside it fade on the map, and the heatmap switches to every route serving those stops.
4. **When:** drag 3 PM to 7 PM. Now the KPIs describe that stretch at that time of day.

[Open this view](http://localhost:8550/#route=156&dir=1&stretch=6.6-12.2&days=weekday&hours=15-18)

**Why linking matters:** the profile shows where delay is added, the stretch brush turns that into numbers, and the heatmap answers a question the profile can't: is this one route's problem, or a shared corridor? Here it's a corridor of 15 routes.

---

## 3. Which trips get cancelled?

**Finding.** Announced cancellations cluster at rush hour and are almost always put down to staffing. By rate, the hardest-hit routes are small, low-frequency routes rather than the busy ones.

- **68 of 85** weekday cancellations (**80%**) fell in the rush hours (5–10 AM, 3–8 PM), which carry **61%** of weekday arrivals.
- **96%** cite "operator availability" (no driver available).
- Most cancellations by count: routes **165** Westwood–New York (7), **551** Philadelphia–Atlantic City (7), **836** Asbury Park–Freehold (6).
- By rate: **836** lost 6 of about 53 trips (**about 1 in 9**), and **838** Freehold–Red Bank 5 of about 51, against **about 4 in 1,000** systemwide.

**How the linked views get you there**
1. **Disruptions:** choose Weekdays. The orange cancellation dots bunch at the morning and evening rush each day, under the hourly reliability strip.
2. **When:** drag 3 PM to 8 PM. The ranking and the cancelled-trip list follow, and the timeline dims the other hours.
3. **Most cancelled trips:** click route 836. Every view switches to it: the map shows where it runs, the KPIs show how reliable it is when it does run, and the list shows which departures were dropped.

[Open this view](http://localhost:8550/#days=weekday)

**Why linking matters:** the timeline shows when cancellations happen, the ranking shows where, and selecting a route connects them to how that route performs on the trips that do run.

---

## Caveats to state alongside these findings

- **Five full days of data.** These are patterns from Nov 6–10, not seasonal trends. There's only one weekend so far.
- **Arrival times are inferred.** A stop drops out of the real-time feed when the bus passes it, and the last prediction before that is taken as the arrival. The first stops of a trip are often missing, so some profiles start a few miles in.
- **Cancellations are only those NJ Transit announced in alerts.** A trip that silently didn't run isn't counted. Rates use the number of trips observed running as the base, so small routes have noisy rates.
- **Typical delay and the buffer are approximate.** They're interpolated from 11 delay bands.
