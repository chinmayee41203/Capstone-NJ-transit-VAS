# Test plan and results

Final data: Nov 5 – Dec 13, 2026, three collector exports, 22,392,505 observed arrivals. "After" means from Fri Nov 20, when NJ Transit's feed began listing the terminal stop, so lateness is measured at the gate.

## 1. The proposal's three "I would know I was wrong if…" tests

Carried share = of rush-hour trips leaving a hub that end more than 5 min late, the share already more than 5 min late at the gate. Source: `scripts/carried_by_window.py` → `analysis/hubs/carried_summary.csv`.

| Test (from the proposal) | Result, Nov 20 – Dec 13 | Verdict |
|---|---|---|
| **"Carried in the evening" is wrong** if Port Authority's evening share falls below 50% over the whole week, or is no higher than its morning share. | Whole week **48.2%** (9,944 late trips), against 23.1% in the morning. | **Wrong, narrowly.** It is below 50%. It is still higher than the morning and the highest of the five hubs. |
| **"Built up in the morning" is wrong** if morning shares clear 50% at most hubs. | 15–41% at all five hubs (Secaucus has only 54 late trips). | **Holds.** |
| **"A Port Authority problem" is wrong** if the New Jersey hubs clear 50% in the evening too. | 27–45% at Journal Square, Hoboken, Newark Penn and Secaucus. | **Holds.** |

**The check-in's tighter test** (weekday evening at Port Authority: above 52.5% means carried, below 47.5% means built up): **45.8%** on weekdays (8,752 late trips), so **built up**, like the other hubs.

**Weekdays and weekends disagree**, as the proposal warned they might, so they are reported separately:

| Port Authority, from Nov 20 | Evening rush | Morning rush |
|---|---|---|
| Weekdays | 45.8% (8,752) | 17.3% (1,847) |
| Weekends | 66.1% (1,192) | 54.6% (339) |

**How stable is it?** Port Authority's evening share week by week after the change: 51.3% (Nov 20–25), 60.2% (Thanksgiving week), 44.7% (Nov 30–Dec 6), 47.1% (Dec 7–13). Across the 16 weekdays, the day-level average is 44.7% ± 4.6 (95% interval), and 5 of the 16 days were above 50%.

**Before the feed change** (Nov 6–18), the same measure read 70.7% at Port Authority. Then the first stop the feed showed was a median 8 miles out, past the Lincoln Tunnel, so tunnel delay was counted as "late leaving". That is why the week-one figure in the proposal (66%) pointed to "carried".

## 2. Data checks

| Check | How | Result |
|---|---|---|
| Summaries match the raw export | `scripts/validate_data.py` decodes the browser files exactly as the app does and compares them with the export | **ALL PASS**: 22,392,505 arrivals, 52.57% on time, 16.55% more than 10 min late, every route's count and on-time share, hours 6 and 17 |
| Arrival times are real arrivals | `scripts/check_gps_arrivals.py` compares the feed's arrival time with the bus's GPS position passing the stop, at Journal Square and Port Authority | 88% of 286,239 stop events matched GPS; feed times a median 21–26 s early, 92–97% within 2 min. At the Port Authority gate GPS gives a lower evening carried share than the feed (36–39% vs 44–52% by week), which strengthens "built up" ([gps_check.md](analysis/gps_check/gps_check.md)) |
| The terminal stop is in the feed after Nov 19 | `carried_by_window.csv`, terminal seen % by week | 97–100% every week from Nov 20 at all five hubs; 0% before at four of them |
| Leaving rule matches the timetable | route shape starts within 300 m of the hub vs the timetable's first stop | 100% of 6,056 trips |
| Final-stop arrivals behave like other stops | trips drop out 5.2–6.0 min after their last prediction, like passed stops | included in Plan my trip |
| Collection gaps | gaps over 2 minutes between feed snapshots | Nov 30 9 PM – midnight (between exports); otherwise five gaps of 2–4 min |
| Builds from a clean clone | `git clone`, `npm ci`, `npm run build` | passed at check-in (Dec 3); re-run before submission |

## 3. App checks (run in the browser on the final data, Dec 15)

All passed. `npm run build` succeeds, and there were no console errors on any page.

| Page | Check |
|---|---|
| All routes | Header shows Nov 5 – Dec 13 and 22.39M arrivals. Brushing hours, picking a route, a stop or a stretch filters all five views. "Copy link" reopens the same view. Each guided question's "Show me" opens the view it describes. |
| All routes | Guided questions skip stops that only a once-a-day variant serves. Fixed during this check: with five weeks of data, a single late trip on route 115's variant stops (23 arrivals) had become the "delay builds up" example. |
| All routes | Cancellation rates use trip runs. Fixed during this check: NJ Transit reuses trip IDs every day, so counting distinct IDs made route 830's rate look like 1 in 2; with runs it is 1 in 20. |
| Hubs → Plan my trip | Every hub × leaving/arriving × weekday/weekend has an hour to pick, and the charts and the route table update. |
| Hubs → carried or built up | The answer, the before/after chart and the weekday/weekend columns match `carried_summary.csv`. |
| Independent Analysis | Each of the six routes opens. The timetable uses Dec 6–12. The fare calculator gives route 119, zone 2 to 4: $5.45 one way. |
| Hubs, Independent Analysis | Each "Start with a question" card's numbers match the view it opens; "Show me" opens the right tab, hub, direction, hour or route and scrolls to the card. Fixed during this check: the crowding question picked route 88 at 1 AM from a thin overnight sample, so it now looks at 6 AM–10 PM. |
| Ask the data | 33 typed questions checked by hand, covering every kind of answer, plus a route that doesn't exist, a greeting, a stop by street name, and questions the data can't answer. Each was read correctly and its number matches the view its link opens. Fixed during this check: "Where does the 87 lose time?" was read as a hub question, and "Kennedy Blvd" didn't find stops named "JFK Blvd". |
| Ask the data, test pool | 623 labelled questions in `web/ask-test/pool.json` (casual wording, typos, off-topic and can't-answer questions included), run with `web/ask-test/check.js`. First run 520 passed (83%); after adding the missing wordings, all 623 pass. |
| Phone width | At 375 px wide, no page scrolls sideways; wide tables scroll inside their own box. Fixed during this check: the Hubs tab bar and the fare-zone list were a few pixels too wide. |

## Limitations to state with the results

- About five weeks of data, including Thanksgiving. These are short-term patterns, not seasonal ones.
- Weekend samples are small at the New Jersey hubs (14–326 late trips), so those weekend figures are indicative only.
- Arrival times are the feed's last prediction before a stop drops out. They are not measured at the curb.
- The 5-minute cut-off, the 50% line and the rush windows are my choices, named in the proposal.

## 4. Follow-up tests (Dec 15)

| Test | Would show it wrong | Result |
|---|---|---|
| Weekends at Port Authority are carried because buses have less slack | Weekend layovers no shorter AND standardising for slack leaves the weekday/weekend gap unchanged | **Partly supported.** Layovers are the same (23–24 min evening); inbound buses arrive later and use them up more often (40% vs 31%). Slack explains about half the evening gap (65% → 54% vs 44%) and most of the morning gap (50% → 23% vs 16%). |
| Terminals reset lateness (control: Jersey City Heights, no terminal) | Buses entering the Heights late leave it on time about as often as late buses at Port Authority leave on their next trip | **Holds.** Late in, late out: Heights 87% / 94% (weekday / weekend evening) vs Port Authority 39% / 54%. |
| First stop vs end of trip view agrees with the carried share | The 2×2 on the Hubs page gives a different share than the table | **Holds.** Port Authority weekday evening: 4,008 carried of 8,752 late finishers = 45.8%, same as the table. |
