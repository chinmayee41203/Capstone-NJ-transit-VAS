**Capstone proposal. Track: Visual Analytics System.**
**Name - Chinmayee Mayekar**

### 1. What is the question?

Whether late NJ Transit buses leaving a major hub in the rush hours (6–9 AM and 4–7 PM, Monday to Sunday) were *already late when they left*, rather than falling behind on the road. I expect evening lateness to be carried out of the hub and morning lateness to be built up on the road. I also want to know whether that is a Port Authority problem or a hub problem, comparing Port Authority Bus Terminal, Journal Square, Hoboken Terminal, Newark Penn and Secaucus Junction.

I measure it per trip: of the rush-hour trips that finish more than 5 minutes late, what share were already more than 5 minutes late at their first observed stop. Above 50% I call that hub's lateness **carried**; below, **built up**. Three choices here are mine: the 5-minute cut-off (I have not confirmed NJ Transit's official definition), the 50% line (it just means "most"), and using the same rush windows on weekends. I would rather name them now than argue about them in December.

I would know I was wrong in three ways:

- **"Carried in the evening" is wrong** if Port Authority's evening share falls below 50% over the whole week, or is no higher than its morning share.
- **"Built up in the morning" is wrong** if morning shares clear 50% at most hubs.
- **"A Port Authority problem" is wrong** if the New Jersey hubs clear 50% in the evening too.

Week one, all seven days, already splits. In the evening, Port Authority is at 66% (against 38% in the morning) and Journal Square at 61% (against 33%). But Hoboken (39%) and Newark Penn (31%) stay below the line in the evening, and no hub's morning share clears 50%. If the split holds, the interesting finding is what separates the two groups of hubs.

### 2. What data answers it, and have you opened it?

One source, collected by me. NJ Transit's Bus GTFS-Realtime G2 API (`pcsdata.njtransit.com`) keeps no history, so since 5 November my collector has polled it every 30 seconds and archived each version of the static timetable (GTFS).

I have opened and profiled the 5–11 November 2026 export and written a data dictionary. It holds 2.92 M stop-level rows (2.68 M observed arrivals) across 245 routes and 14,786 stops, plus 11.3 M GPS pings. Port Authority routes alone account for 804 k arrivals. The fields I rely on are `trip_id, route_id, headsign, stop_id, stop_sequence, dist_mi` (miles along the route), `sched_ts`, `arrival_est_ts` and `delay_est_s`. The export covers every day of the week, including one weekend (7–8 November). The collector is still running, so by the check-in I expect about four weeks, all of November 2026, with four weekends.

**Joins, all checked:**

- `trip_id` links arrivals to the static timetable: 25,854 of 25,854 trips matched.
- `stop_id` links arrivals to stop coordinates.
- `trip_id` links GPS pings to arrivals: 78% of GPS-tracked trips match. I have not yet checked what the other 22% are.

There is no hub field, so I define a hub as every stop within 300 m of the terminal (14 stops at Secaucus Junction, up to 97 at Port Authority). A trip is **leaving** a hub if the hub is in its first 0.5 miles. Port Authority needs a headsign rule instead, because its origin stops barely appear in the data (section 4).

### 3. What form does the artifact take?

A one-screen linked-view web app (D3 + MapLibre, about 6 MB of pre-aggregated data). Five linked panels already work on the full dataset: **Where** (stop map), **When** (route × hour heatmap), **Along the route** (delay by stop), **How late** (delay distribution) and **Disruptions** (cancellation and alert timeline). The capstone work is a **hub mode** across them:

1. A hub selector: leaving or arriving; morning or evening rush; weekdays, weekends or the whole week.
2. The along-the-route panel re-based to miles from the hub, with AM and PM overlaid. This is the view that answers the question: a line that starts high means carried, a line that climbs means built up.
3. A first-stop vs end-of-trip comparison in the distribution panel.
4. **Jersey City Heights** as a pass-through comparison with no terminal (128 stops, 12 routes): do buses arrive late or lose time crossing it? In the evening rush of week one, 52% arrived late and 57% left late (692 trips).
5. **GPS timing of each bus past a fixed point** just after each hub, to fix the measurement problem in section 4.

### 4. What do you expect to be hard?

The first-stop measurement, and specifically whether its gaps are random. NJ Transit removes a stop from the feed only after the bus passes it, and origin stops almost never show up as observed. So "late at the first stop" really means "late at the first stop I happened to observe". At the New Jersey hubs that stop is a median 0.3 miles out, which is fine. For Port Authority evening-rush trips it is a median **8 miles** out, against 3 miles in the morning rush: the near-terminal stops go missing exactly on the most congested trips.

I do not know why yet. NJT may not publish predictions until a bus clears the Lincoln Tunnel, or the stops may drop out between my 30-second polls. If congestion causes the gaps, I measure "first stop" further down the road on exactly the worst trips. That pushes Port Authority toward "carried" for reasons unrelated to the terminal, and makes the comparison unequal: Port Authority's first stop includes the tunnel, the others' do not. Missing data I can report. Missing data that is not random changes what the 66% means.

My fallback is to compare every hub at the same distance (3–5 miles out). That is fairer, but it hides the first few miles, which is where the question lives.

The second problem is what "rush hour" means on a weekend. Weekends may not behave like weekdays, and week one already has a result I cannot explain: on weekend mornings, 86% of late Port Authority departures (149 trips) were already late at their first stop, against 24% on weekdays. It could be real (fewer buses, so no recovery time between trips), an artefact of weekend schedules, or one odd Saturday, since there is only one weekend so far. If weekdays and weekends keep disagreeing, I will report them separately rather than average them into one whole-week number.

Two smaller things I have not resolved:

- **Whether the frozen times are actual arrivals.** Passed stops stay in the feed for 5–120 minutes, frozen, before dropping out. I assume the frozen time is the actual arrival but have not checked it against GPS.
- **Sample size.** Secaucus Junction has only 12 evening-rush departures all week, none on the weekend, and Journal Square has only 18 on the weekend. If four weeks is still too thin, I will merge the New Jersey hubs into one group.

The collector also runs on my own machine, so every outage leaves a gap in the hour-of-day pattern I am measuring.

### Cut list

1. **Jersey City Heights.** It needs its own boundary (currently a rough rectangle), a separate "passing through" classification and a view mode. The five hubs answer the question without it.
2. **GPS fixed-point timing.** It means processing 11 M pings and choosing a crossing point for every hub. Without it I keep only the cheaper matched-distance comparison and state openly that Port Authority's first few miles stay unmeasured.
