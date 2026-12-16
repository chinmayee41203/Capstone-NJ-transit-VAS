# GPS spot-check of arrival times, and the Nov 19 feed change (Journal Square and Port Authority)

**Question (professor's step 1).** The hub measure rests on the export's arrival times: the last prediction before a stop dropped out of NJ Transit's feed (the "frozen" time). Are those times when the bus really passed the stop?

**Answer.** Yes, for stops a bus drives past: the export runs about 20–30 seconds early, and 92–97% of times are within 2 minutes of GPS. But checking this over the full month showed something bigger: **NJ Transit changed its feed on Nov 19**, and that changes what "late at the first stop" means at Port Authority.

Data: all three exports combined (Nov 6 to Dec 13, 9 PM; re-run Dec 15). Scripts: `scripts/check_gps_arrivals.py`, `scripts/carried_by_window.py`. Output: `summary.csv`, `carried_share.csv`, `weekly.csv`, `carried_by_window.csv`.

## Method

1. **Hub** = every stop within 300 m of the terminal. **Leaving trip** = a trip run whose route shape starts at the hub. This agrees with the GTFS timetable's first stop on 100% of the 6,056 trips both cover. **Rush** = scheduled departure 6:00–8:59 or 16:00–18:59, all days.
2. For the first 8 observed stops of each leaving trip run (286,239 stop events on 36,591 trip runs), use the bus's own GPS pings (one about every 32 s).
3. **Stops the bus drives past:** find where the GPS track passes closest to the stop (interpolated between pings; within 75 m; ping gap of 3 minutes or less). **Origin stops** (the terminal itself): the bus parks at the gate, so use the moment the track leaves 75 m of the stop, i.e. the departure. 88% of stop events match.
4. Compare: export time minus GPS time.

## 1. Arrival times are accurate (stops the bus drives past)

| Hub | Rush | Stop events | Median difference | Within 1 min | Within 2 min | Agree on ">5 min late" at first stop |
|---|---|---|---|---|---|---|
| Journal Square | AM | 20,466 | −21 s | 90% | 97% | 95% |
| Journal Square | PM | 21,440 | −22 s | 86% | 94% | 91% |
| Port Authority | AM | 50,811 | −24 s | 86% | 94% | 96% |
| Port Authority | PM | 159,548 | −26 s | 83% | 92% | 89% |

88% of stop events matched a GPS track (252,265 of 286,239).

At origin stops, measured as departures, agreement is weaker (44–80% within 2 minutes by week). GPS inside and around a terminal is less precise, and the gate-departure moment is harder to pin down. Treat terminal-departure times as approximate.

## 2. The feed changed on Nov 19

Share of trip runs whose **origin stop** appears in the feed, systemwide:

| Until Wed Nov 18 | Thu Nov 19 | From Fri Nov 20 |
|---|---|---|
| about 59% (the big terminals never: Journal Square and Port Authority 0%) | 64% | about 99% (terminals included) |

So before Nov 19, "first observed stop" for a Port Authority evening trip was a median **8 miles** out, past the Lincoln Tunnel. From Nov 20 it's the terminal itself.

## 3. What that does to the carried share

Carried share = of leaving rush-hour trip runs that end more than 5 minutes late, the share already more than 5 minutes late at the first observed stop (export times).

| Hub | Rush | Nov 6–18 (terminal not observed) | Nov 20–25 (terminal observed, before Thanksgiving) | Nov 26–29 (Thanksgiving) |
|---|---|---|---|---|
| Journal Square | AM | 28% (443 late trips) | 21% (202) | 24% (29) |
| Journal Square | PM | 50% (549) | 49% (253) | 35% (68) |
| Port Authority | AM | 31% (1,125) | 25% (625) | 19% (102) |
| Port Authority | PM | **71%** (5,225) | **51%** (2,902) | 60% (507) |

- **Port Authority evening:** measured 8 miles out it looked clearly *carried* (71%). Measured at the terminal it's **on the line** (51%). The typical delay at the first stop drops from 5.5 to 2.8 minutes, while the delay at the end stays similar (9.4 vs 11.2 minutes). Much of what looked "carried" was added in the first miles: the tunnel and helix.
- **Journal Square evening:** about 50% in every window. Its first stop was always about 0.3 miles out, so the feed change made no difference.
- **Mornings:** clearly *built up* at both hubs in every window.

## What this means

- The frozen times can be trusted as arrival times. State the 20–30 s offset and the 92–97% agreement as limitations.
- **Measure at the terminal, using Nov 20 onward.** Before Nov 19 the Port Authority number includes the tunnel, which is the bias the proposal warned about.
- The terminal-observed window was short at first (6 days before Thanksgiving), so the collector kept running into December. See the final section below.
- Both evening shares (Port Authority 51%, Journal Square 49%) sit near 50%. For the test, use clear-cut cases (mornings) or report evenings as "about half".

## Final data (re-run Dec 15, through Dec 13)

With two more ordinary weeks, the feed's carried share at Port Authority in the evening came in under 50%: 44.2% (week of Nov 30) and 46.6% (week of Dec 7). Over Nov 20 – Dec 13 it is 48.2%: 45.8% on weekdays and 66.1% on weekends (`analysis/hubs/hubs_log.md`).

**GPS reads the gate as less "carried" than the feed does.** From Nov 20 the first stop is the gate itself, where the GPS time is the moment the bus leaves 75 m of the stop. On that measure, Port Authority's evening carried share is lower every week:

| Port Authority evening, week of | Feed times | GPS times | Late trips |
|---|---|---|---|
| Nov 23 | 52.0% | 39.3% | 1,792 |
| Nov 30 | 44.2% | 35.6% | 2,453 |
| Dec 7 | 46.6% | 36.5% | 2,461 |

At the first stop, the feed called a trip more than 5 min late while GPS did not 1,577 times; the reverse happened 542 times. One possible reason (not tested): the feed's prediction for the gate may lag when a bus waits there. But GPS at a gate is also the least precise point, so the gate-departure carried share is uncertain by a few points either way. Both measures put Port Authority's evening below 50% in every ordinary week from Nov 30, and the weekday share is lower than the whole week (weekends run higher), so the weekday reading is **built up** either way.
