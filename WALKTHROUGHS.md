# Exploration walkthroughs

Four explorations through the NJ Transit Bus Visual Analysis System. Each one shows a finding that only comes out by **moving between linked views**: a selection made in one view narrows, recolors or highlights the others.

- **Data:** NJ Transit's real-time bus feed, Nov 5 – Dec 13, 2026 (three collector exports): 22.39 M observed arrivals, 258 routes, 37 full days.
- **On time** means 1 minute early to 5 minutes late. **Buffer** is the delay 9 in 10 arrivals beat.
- **Links** open the exact view in the live app at https://nj-transit-vas-capstone.vercel.app/. To use a local copy instead (`cd web && npm run dev`), swap the address for `http://localhost:5173/`.
- Walkthroughs 1–3 are also on the All routes page under **Start with a question**. There the numbers are computed live, so they update when the data is rebuilt.

---

## 1. When is the bus least reliable?

**Finding.** The weekday evening rush is far worse than the morning rush, and the worst route is a short local loop where delay snowballs trip after trip through the afternoon.

| Weekdays | On time | More than 10 min late | Typical delay | Buffer |
|---|---|---|---|---|
| 7–10 AM | 55% | 14% | 2.7 min | 12.5 min |
| 5–8 PM | **39%** | **31%** | **5.4 min** | **23.4 min** |

The worst busy route from 5 to 8 PM is **822** (Plainfield – North Plainfield): **3% on time**, 95% more than 10 minutes late, typically 32 minutes late. In the morning it's 57% on time. All 23 of its daily trips are scheduled as one bus's day (a single block), so each trip starts as late as the last one ended. On a typical weekday the first trip of the afternoon leaves about 1 minute late and the 6 PM trip about 40 minutes late.

**How the linked views get you there**
1. **Filter row → Weekdays.**
2. **When (heatmap):** drag 5 PM to 8 PM on the hour axis. The KPI tiles, the map colors and the histogram all switch to that window, and the histogram's bars shift right of the all-day comparison ticks.
3. **When:** with "Worst first", the top rows are now the worst evening routes. The ranking is computed inside the brushed window, not over the whole day.
4. **Click route 822.** The map zooms to its loop, and "When" shows its row going from green in the morning to dark by mid-afternoon.

[Open this view](https://nj-transit-vas-capstone.vercel.app/#/routes?days=weekday&hours=17-19&route=822)

**Why linking matters:** an all-day chart ranks routes by their average. The evening collapse of route 822 (57% → 3%) only appears when the time brush re-ranks the heatmap.

---

## 2. Where along a route does the delay build up?

**Finding.** On the busiest routes into Port Authority, most of the delay is added in the last few miles before the terminal, and many routes share that approach.

- **Route 156** toward Port Authority: typical delay is **3 min** at Bergenline Ave & 80th St (mile 6.6) and **16 min** at Port Authority (mile 12.1), only 5.5 miles later.
- On that stretch on weekdays between 3 and 7 PM: **14% on time, 63% more than 10 min late, buffer of 31 min**. Route 156 as a whole: 48% on time.
- 49 other routes share the stretch, most of them on the final approach into Port Authority.
- The Disruptions panel's delay alerts point the same way: NJ Transit repeatedly posts delays for service into and out of Port Authority because of Lincoln Tunnel and Route 495 traffic.

**How the linked views get you there**
1. **Select route 156** (Route box, or click its row in the heatmap).
2. **Along the route:** choose "To Port Authority Bus Terminal". The line is flat for 6 miles, then climbs.
3. **Along the route:** drag across the climbing part. That sets a **stretch**: the KPIs and histogram narrow to those stops, stops outside it fade on the map, and the heatmap switches to every route serving those stops.
4. **When:** drag 3 PM to 7 PM. Now the KPIs describe that stretch at that time of day.

[Open this view](https://nj-transit-vas-capstone.vercel.app/#/routes?route=156&dir=1&stretch=6.6-12.2&hours=15-18&days=weekday)

**Why linking matters:** the profile shows where delay is added, the stretch brush turns that into numbers, and the heatmap answers a question the profile can't: is this one route's problem, or a shared corridor?

---

## 3. Which trips get cancelled?

**Finding.** Announced cancellations cluster at rush hour and are almost always put down to staffing. By rate, the hardest-hit routes are small shore routes, not the busy ones.

- **683 of 841** weekday cancellations (**81%**) fell in the rush hours (5–10 AM, 3–8 PM), which carry **61%** of weekday arrivals.
- **98%** cite "operator availability" (no driver available).
- 918 cancellations announced in all. Most by count: routes **830** Asbury Park – Point Pleasant Beach (37), **99** (36) and **13** (29).
- By rate: **830** lost 37 of about 747 trips (**about 1 in 20**), against **about 2 in 1,000** systemwide.

**How the linked views get you there**
1. **Disruptions:** choose Weekdays. The orange cancellation dots bunch at the morning and evening rush each day, under the hourly reliability strip.
2. **When:** drag 3 PM to 8 PM. The ranking and the cancelled-trip list follow, and the timeline dims the other hours.
3. **Most cancelled trips:** click route 830. Every view switches to it: the map shows where it runs, the KPIs show how reliable it is when it does run, and the list shows which departures were dropped.

[Open this view](https://nj-transit-vas-capstone.vercel.app/#/routes?days=weekday)

**Why linking matters:** the timeline shows when cancellations happen, the ranking shows where, and selecting a route connects them to how that route performs on the trips that do run.

---

## 4. Is lateness at the hubs carried out of the terminal, or built up on the road?

**Finding.** Built up on the road, at all five hubs, in both rush hours on weekdays. Port Authority on weekends is the exception.

- **Morning rush:** 15–41% of late buses were already late leaving the hub.
- **Evening rush, New Jersey hubs:** 27–45%.
- **Evening rush, Port Authority:** 48% over the whole week, but that splits into **46% on weekdays** (built up) and **66% on weekends** (carried). On weekend mornings it's 55%, against 17% on weekdays.
- Before NJ Transit's Nov 19 feed change, Port Authority evening looked 71% carried. The feed then left out the terminal stop, so lateness was measured 8 miles out, past the Lincoln Tunnel.

**How the views get you there**
1. **Hubs → Late from the terminal, or on the road?** The answer card states the result. The chart compares each hub before and after the feed change, with the 50% line marked.
2. **Toggle Evening / Morning rush.** The table adds the weekday and weekend split, and "Week by week" shows the terminal stop appearing in the feed from Nov 20.
3. **Hubs → Plan my trip:** pick Port Authority, Leaving from, Weekdays, 5 PM. The decision cards turn the same data into when to be at the gate and how late the bus usually leaves. Switch to Weekends to see the carried share rise.

[Open the Hubs page](https://nj-transit-vas-capstone.vercel.app/#/hubs)

**Why linking matters:** the before/after chart shows the measurement problem, the week-by-week table shows when it was fixed, and Plan my trip turns the corrected numbers into a decision for one hub, direction, day and hour.

---

## Caveats to state alongside these findings

- **About five weeks of data, including Thanksgiving.** These are short-term patterns, not seasonal trends.
- **Arrival times are inferred.** A stop drops out of the real-time feed when the bus passes it, and the last prediction before that is taken as the arrival. A GPS check found these times about 20–30 seconds early, with 92–97% within 2 minutes.
- **Cancellations are only those NJ Transit announced in alerts.** A trip that silently didn't run isn't counted. Rates use the trips observed running as the base, so small routes have noisy rates.
- **Typical delay and the buffer are approximate.** They're interpolated from 11 delay bands.
