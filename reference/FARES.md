# NJ Transit fares and zones for the personal-use routes

**Current fares, effective July 1, 2026** (the latest 3% annual increase). Checked Dec 2, 2026 against NJ Transit's own fare charts and route timetables. Machine-readable copy: `fares_2026-07-01.json`.

## How bus fares work

Your fare depends on **how many fare zones you travel through**. Each time the bus crosses a zone boundary, the trip is one more zone. Trips to or from **New York** use the **interstate** prices. Trips within New Jersey use the **intrastate** prices.

| Zones | Within New Jersey (adult) | To/from New York (adult) | Child (5–11) / senior (62+), NJ | Child / senior, NY |
|---|---|---|---|---|
| 1 | **$1.90** | $2.20 | $0.85 | $0.95 |
| 2 | **$3.00** | **$4.20** | $1.25 | $1.85 |
| 3 | **$3.80** | **$5.45** | $1.60 | $2.45 |
| 4 | $4.55 | **$7.30** | $2.10 | $3.20 |

A one-zone transfer costs $0.85 (children and seniors $0.40). Transfers aren't available to or from New York. You need a ticket or pass *before* boarding at Port Authority.

## Zones by route

| Route | Zone 1 | Zone 2 | Zone 3 | Zone 4 | Full trip |
|---|---|---|---|---|---|
| **2** Journal Sq – Secaucus | Jersey City: Journal Square, JFK Blvd at Carlton Ave, Bulk Mail Center | Secaucus: County Ave, Town Hall, Meadowlands Pkwy, Secaucus Junction | | | 2 zones, **$3.00** |
| **85** Hoboken – American Dream | Hoboken Terminal, Congress St | Union City (32nd St), Harmon Meadow, Mill Creek | American Dream | | 3 zones, **$3.80** |
| **87** Gates Ave – Hoboken | Whole main route: Gates Ave, Journal Square, Hoboken | (early-morning trips to Secaucus only*) | | | 1 zone, **$1.90** |
| **88** Journal Sq – North Bergen (incl. **88C**) | Journal Square, Central Ave (88C), up to JFK Blvd & 8th St | JFK Blvd at 32nd St, Bergenline at 49th St, Nungessers | | | 2 zones, **$3.00** |
| **119** Bayonne – New York | Bayonne (2nd St, 27th St) | Jersey City: Pamrapo to Journal Square to Congress St | Hoboken/Weehawken (Willow Ave at 15th St) | New York (Port Authority) | 4 zones, **$7.30** |
| **126** Hoboken – New York | Jersey City (Hamilton Park) | Hoboken and Weehawken | New York (Port Authority) | | 3 zones, **$5.45** |

Zone boundaries, as printed on the timetable maps:

- **2:** Jersey City / Secaucus border.
- **85:** Paterson Plank Rd at Summit Ave; Rt 3 at the Hackensack River.
- **88:** JFK Blvd and 8th St.
- **119:** JFK Blvd at 63rd St; Congress St and Paterson Plank Rd; NJ/NY state line.
- **126:** Grove St & Observer Hwy; NJ/NY line.

\* Route 87's map shows no fare boundary on the main route. Its fare box also lists a 2-zone price, most likely for the early-morning Owl trips to Secaucus, but the timetable doesn't state that outright.

### Common trips

| Trip | Zones | Fare |
|---|---|---|
| 119: Journal Square → Port Authority | 3 (interstate) | $5.45 |
| 119: Hoboken (Willow Ave) → Port Authority | 2 (interstate) | $4.20 |
| 119: Bayonne → Journal Square | 2 (intrastate) | $3.00 |
| 126: Hoboken → Port Authority | 2 (interstate) | $4.20 |
| 88: Journal Square → 8th St | 1 | $1.90 |
| 85: Hoboken → Mill Creek | 2 | $3.00 |

## Sources

- Effective date: [njtransit.com/adjustedfares](https://www.njtransit.com/adjustedfares) ("Adjusted Fares (Effective July 1, 2026)").
- Fare charts: [Northern Intrastate](https://content.njtransit.com/sites/default/files/marketing/website/pdf/Fares/Northern%20Intrastate.pdf), [Northern Interstate](https://content.njtransit.com/sites/default/files/marketing/website/pdf/Fares/Northern%20Interstate.pdf), via [njtransit.com/bus-fare-charts](https://www.njtransit.com/bus-fare-charts).
- Route timetables, `https://content.njtransit.com/pdf/schedules/bus/<route>`: routes 2, 85 and 88 issued 7/1/26; routes 87, 119 and 126 issued 9/5/26. Zones were read from each timetable's map; the fares match the cash-fare box printed on each timetable.
- NJ Transit plans a 3% increase every July. Re-check after July 1, 2027.
