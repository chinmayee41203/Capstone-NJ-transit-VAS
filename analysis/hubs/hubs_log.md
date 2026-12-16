# Hub log: carried or built up, before and after NJ Transit's Nov 19 feed change

This log records, for each of the five hubs, whether rush-hour lateness is **carried** out of the hub or **built up** on the road. It records the number twice: before and after NJ Transit changed its data on **Nov 19, 2026**. The sections below explain the rule, the change, and why there are two numbers.

Data: NJ Transit real-time bus feed, Nov 6–30, 2026 (13.9M observed arrivals). Recompute with `scripts/carried_by_window.py`. Numbers are in `carried_summary.csv` (before / after) and `carried_by_window.csv` (by week).

## The rules

**Hubs.** Port Authority Bus Terminal, Journal Square Transportation Center, Hoboken Terminal, Newark Penn Station, Secaucus Junction. A hub is every stop within 300 m of the terminal.

**Which buses count (the start rule).** A bus counts as *leaving* a hub when its trip **starts** there: its first stop is at the hub. Buses that only pass through a hub don't count.

**Rush hours.** Scheduled departure 6:00–8:59 AM (morning) or 4:00–6:59 PM (evening), every day of the week.

**The measure.** Take every leaving rush-hour trip that **ends more than 5 minutes late**. Count how many of them were **already more than 5 minutes late at the first stop we can see**.

- More than half already late at the start: lateness is **carried** out of the hub.
- Less than half: the bus left about on time and lost time on the road, so lateness is **built up**.

The 5-minute cut-off and the 50% line are choices made in the proposal, not NJ Transit definitions.

## What changed on Nov 19

NJ Transit's live data lists, for every bus trip, its **upcoming stops** with predicted times. When the bus passes a stop, that stop disappears from the list. That disappearance is how arrival times are known.

- **Until Wed Nov 18**, the list **left out each trip's first stop**: the gate or bay inside the terminal. The first stop we could see was the next one down the road.
- **From Fri Nov 20**, the list **includes the terminal stop** for about 99% of trips at all five hubs. Thu Nov 19 was the changeover day.

| Hub | First stop we could see **before** Nov 19 | First stop we see **after** Nov 20 |
|---|---|---|
| Port Authority | Marginal Rd N at Pleasant Ave / Blvd East, Weehawken (about **8 miles** out in the evening rush, **across the Lincoln Tunnel**) | Port Authority Bus Terminal |
| Journal Square | JFK Blvd at Van Winkle Ave (about 0.3 miles) | Journal Square Transportation Center |
| Hoboken | Washington St at 1st St (about 0.3 miles) | Hoboken Terminal |
| Newark Penn | Raymond Blvd 170' W of McCarter Hwy (about 0.3 miles) | Bus Lanes (Raymond Blvd side), Newark Penn |
| Secaucus | Seaview Dr Extension at New County Rd (about 0.4 miles) | Secaucus Junction Bus Plaza |

**Why this matters.** "Already late at the first stop we can see" means something different before and after:

- **Before**, at Port Authority it meant "late after crossing the tunnel". A bus that left its gate on time and lost time in the helix and tunnel still looked "already late".
- **After**, it means "late leaving the gate", which is what the question asks.

At the four New Jersey hubs the "before" stop was only a few blocks away, so the change matters little there.

## Before and after, all five hubs

Carried share among late trips (number of late trips in brackets).

### Evening rush (4–7 PM)

| Hub | Before Nov 19 (first visible stop) | After Nov 20 (at the terminal) | Change | Reading |
|---|---|---|---|---|
| **Port Authority** | **70.7%** (5,225), carried | **50.4%** (3,948), on the line | **−20.3** | Most of the old "carried" was tunnel delay |
| Journal Square | 50.1% (549), on the line | 46.2% (353), built up | −3.9 | About half; little change |
| Hoboken | 39.5% (526), built up | 42.0% (300), built up | +2.5 | Built up |
| Newark Penn | 41.6% (948), built up | 35.1% (700), built up | −6.5 | Built up |
| Secaucus | 40.1% (167), built up | 35.3% (116), built up | −4.8 | Built up (small sample) |

### Morning rush (6–9 AM)

| Hub | Before Nov 19 | After Nov 20 | Change | Reading |
|---|---|---|---|---|
| Port Authority | 31.1% (1,125) | 24.9% (872) | −6.2 | Built up |
| Journal Square | 28.2% (443) | 22.2% (284) | −6.0 | Built up |
| Hoboken | 41.6% (389) | 35.7% (199) | −5.9 | Built up |
| Newark Penn | 22.8% (747) | 15.2% (546) | −7.6 | Built up |
| Secaucus | 51.9% (27) | 36.4% (22) | −15.5 | Too few trips to read |

## What the log says

1. **Mornings are built up everywhere**, before and after. Buses leave the hubs about on time and fall behind on the road.
2. **Evenings at the New Jersey hubs are built up too** (35–46% after the change). Journal Square is the closest to half.
3. **Port Authority evening is the only case that changes its reading.** It looked clearly carried (71%) when measured across the tunnel. Measured at the gate it's about half (50%). It's still the highest of the five hubs in the evening, but by far less than it first seemed.
4. For the proposal's "is it a Port Authority problem?" test: Port Authority stands out in the evening by about 4–15 points, not the 30 points the first-week data suggested.

## Cautions

- **The "after" window is short:** Nov 20–30, 10 days, including Thanksgiving (Nov 26–27, reduced service). Data through Dec 10 will roughly double it, so re-run then.
- Arrival times are the feed's last prediction before a stop drops out. A GPS check found them about 20–30 seconds early, with 92–97% within 2 minutes (`analysis/gps_check/`). Times at the terminal gate itself are less precise.
- Secaucus has few rush-hour trips; treat its numbers as indicative only.

## Hub mode ("Plan my trip" on the Hubs page)

Script: `scripts/build_hub_mode.py` → `web/public/data/hub_mode.json`. For each hub, leaving or arriving, weekday or weekend, and scheduled hour, it gives the delay at the hub stop (a minute-by-minute histogram). From that the page works out "be at the stop by" (19 in 20 buses leave no earlier) and "leave a buffer of" (9 in 10 buses arrive within it). It also has delay by distance from the hub (morning, evening and the rest of the day) and a route-by-route table.

Differences from the carried-share log above:

- **Buses passing through count.** A rider at Journal Square boards the 87 and the 119 as they pass through, so Hub mode counts every bus that serves a hub stop, not only buses that start there. Leaving is measured at the first hub stop the bus serves; arriving at the last one.
- **Terminal arrivals are included.** At a trip's final stop NJ Transit drops the whole trip from the feed instead of the stop (`gone_reason = trip_dropped`), so the export's `arrivals` view leaves out almost every arrival at a terminal. We checked those final-stop predictions: the trip disappears 5.2–6.0 minutes (10th–90th percentile) after its last predicted time, exactly as a stop does once a bus passes it. So the last prediction is as good an arrival time there as anywhere else. Hub mode keeps them when the trip vanished 3–10 minutes after that prediction. This took Hoboken arrivals from 99 to 3,366 trip runs.
- Buses starting at a hub are measured at the gate from Nov 20 only. Thanksgiving (Nov 26) is left out.
- The weekday/weekend carried shares in Hub mode use the trip's true final arrival (including the terminal), so they differ slightly from the table above. For example, Port Authority weekday evening is 47% in Hub mode vs 50% above, which covers all days.

First readings (weekdays):

- **Journal Square, leaving at 5 PM:** 12% of buses (mostly the 87 and 119 passing through) leave more than a minute ahead of schedule. Be at the stop 4 minutes early; typical bus 4 minutes late.
- **Port Authority, arriving at 5 PM:** typical bus 18 minutes late, only 6% on time. Leave a 40-minute buffer (46 for something you can't miss). The last half mile (helix and ramps) adds the most in the evening.

## Final data (Nov 5 – Dec 13): the answer

Re-run on Dec 15 with the third export (Dec 1 – Dec 13, 8:59 PM). The "after" window is now Nov 20 – Dec 13: 16 weekdays and 8 weekend days. The terminal stop stayed in the feed every week (97–100% at all five hubs).

| Carried share, from Nov 20 | Evening, whole week | Evening, weekdays | Evening, weekends | Morning, whole week |
|---|---|---|---|---|
| Port Authority | **48.2%** (9,944) | **45.8%** (8,752) | **66.1%** (1,192) | 23.1% (2,186) |
| Journal Square | 45.4% (887) | 48.7% (702) | 33.0% (185) | 23.9% (766) |
| Hoboken | 40.3% (776) | 35.5% (583) | 54.9% (193) | 36.9% (563) |
| Newark Penn | 36.7% (1,834) | 38.1% (1,508) | 30.1% (326) | 15.3% (1,384) |
| Secaucus | 26.6% (282) | 28.2% (252) | too few (30) | 40.7% (54) |

Late trips in brackets. Port Authority evening, week by week: 51.3% (Nov 20–25), 60.2% (Thanksgiving week), 44.7% (Nov 30 – Dec 6), 47.1% (Dec 7–13). Saturdays run 60–81% every week.

**Reading:**
- Mostly built up on the road.
- Port Authority's evening share fell from 50.4% at the check-in (Nov 20–30) to 48.2%. By the proposal's test (below 50% over the whole week) "carried in the evening" is wrong, narrowly.
- By the check-in's weekday test (below 47.5%) Port Authority on weekdays is built up, like the other hubs.
- Weekends at Port Authority are carried, in the evening (66%) and even in the morning (55%, against 17% on weekdays). The proposal flagged exactly this in week one and said to report weekdays and weekends separately if they kept disagreeing. They did, so the Hubs page now shows both.

## Three follow-ups (Dec 15)

**1. Why weekends differ at Port Authority** (`scripts/weekend_slack.py`, `analysis/hubs/weekend_slack.csv`). Each departure is paired with the trip the same bus ran just before it (same `block_id`, same service date). Idea under test: weekend buses have less slack, so a late inbound bus starts its next trip late.

| Port Authority, Nov 20 – Dec 13 (Thanksgiving out) | PM weekday | PM weekend | AM weekday | AM weekend |
|---|---|---|---|---|
| Departures using a bus that just arrived on an inbound trip | 31% | 75% | 99% | 96% |
| Scheduled layover (median) | 24 min | 23 min | 20 min | 21 min |
| Inbound trip late by (median) | 16.9 min | 18.9 min | 3.9 min | 7.6 min |
| Inbound arrived after the next trip was due out | 31% | 40% | 8% | 26% |
| Carried share (turns only) | 44% | 65% | 16% | 50% |
| Weekend share with the weekday slack mix | | 54% | | 23% |

Reading: **partly supported.** Weekend layovers are not shorter; inbound buses are later and use the layover up more often. Standardising for slack closes about half of the evening gap and about four-fifths of the morning gap. On weekday evenings 42% of departures are a bus's first trip of the day, and those are still late at the gate 41% of the time when the trip ends late, so congestion getting into the terminal matters too. Limits: `block_id` comes from the live feed and is not checked against the published blocks; it covers about 70% of weekend and 31% of weekday evening departures as "turns".

**2. First stop vs end of trip** (Hubs page, "Leaving the hub vs the end of the trip"). Delay at the gate and at the end of the trip for each hub, rush and day type, plus the 2×2 (left late or on time × ended late or on time) the carried share is computed from. Port Authority, weekday evening: 36% of 13,466 trips left more than 5 min late; 65% ended more than 5 min late.

**3. Control: Jersey City Heights** (`JCH` box in `scripts/carried_by_window.py`; 119 stops, 11–12 routes). Buses passing through, at least 0.5 mi inside, with observed stops before and after. Of buses entering the Heights more than 5 min late, the share still more than 5 min late on leaving: **87% weekday / 94% weekend (evening), 92% / 84% (morning)**. At Port Authority, of buses arriving more than 5 min late, the share leaving late on their next trip: 39% / 54% (evening), 19% / 48% (morning). Terminals reset lateness; open road doesn't. Weekends at Port Authority reset less.
