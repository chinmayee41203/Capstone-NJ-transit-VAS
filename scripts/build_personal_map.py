"""Map data for the Independent Analysis page: the shape of each of my routes, and its fare zones
placed on the map.

The fare zones in personal.json come from the timetables and name stops in words ("JFK Blvd at 2nd St").
Each name is matched to the closest-named stop that the route actually serves (route_stops.json), so a
zone can be drawn around its own stops. Names that match poorly are printed and left out.

Reads  web/public/data/{personal,routes,route_stops,stops}.json and route_lines.geojson
Writes web/public/data/personal_map.json
"""
import json, re, sys
from difflib import SequenceMatcher
from pathlib import Path

VERBOSE = "-v" in sys.argv
D = Path(__file__).resolve().parent.parent / "web" / "public" / "data"
load = lambda n: json.loads((D / n).read_text(encoding="utf-8"))
personal, routes, rs, stops, lines = (load("personal.json"), load("routes.json"), load("route_stops.json"),
                                      load("stops.json"), load("route_lines.geojson"))

ABBR = {"AVENUE": "AVE", "STREET": "ST", "BOULEVARD": "BLVD", "ROAD": "RD", "DRIVE": "DR", "PLACE": "PL",
        "AND": "&", "TERMINAL": "TERM", "TRANSPORTATION": "TRANS", "CENTER": "CTR", "STATION": "STA"}
def norm(s):
    s = re.sub(r"\(.*?\)", " ", s.upper())
    s = re.sub(r"[^A-Z0-9& ]", " ", s)
    return " ".join(ABBR.get(w, w) for w in s.split())

r_index = {r["short"]: i for i, r in enumerate(routes)}
out = {"built": personal["built"], "routes": {}}
by_key = {r["key"]: r for r in personal["routes"]}

for r in personal["routes"]:
    key = r["key"]
    ri = r_index.get(r["route"])
    if ri is None:
        print("no route", key); continue
    fares = r["fares"] or (by_key.get(r["route"]) or {}).get("fares")
    # 88C runs as route 88 in the feed; its zones are 88's.
    shapes = [f for f in lines["features"] if f["properties"]["r"] == ri]
    served = sorted({rs["s"][i] for i in range(len(rs["r"])) if rs["r"][i] == ri})
    cand = [(norm(stops["name"][s]), s) for s in served]
    zones = []
    for z in (fares or {}).get("zones", []):
        pts = []
        for name in z["stops"]:
            # Try the whole name and any text in brackets (often the stop's own name).
            names = [norm(name)] + [norm(x.replace("/", " at ")) for x in re.findall(r"\((.*?)\)", name)]
            score, s = max(((SequenceMatcher(None, n, c).ratio(), s) for n in names for c, s in cand), default=(0, None))
            if score < 0.7:
                print(f"  {key} zone {z['zone']}: no good match for {name!r} (best {score:.2f}"
                      f"{' ' + stops['name'][s] if s is not None else ''})")
                continue
            if VERBOSE: print(f"    {key} z{z['zone']}: {name!r} -> {stops['name'][s]} ({score:.2f})")
            pts.append({"name": name, "lat": round(stops["lat"][s], 5), "lon": round(stops["lon"][s], 5)})
        zones.append({"zone": z["zone"], "area": z["area"], "stops": pts, "listed": len(z["stops"])})
    # Split each direction's line into runs by fare zone: every point takes the zone of the nearest
    # placed zone stop. With one zone (or none placed) the line stays whole.
    placed = [(p["lat"], p["lon"], z["zone"]) for z in zones for p in z["stops"]]
    segments = []
    for f in shapes:
        coords = [[round(x, 5), round(y, 5)] for x, y in f["geometry"]["coordinates"]]
        zone_of = lambda c: min(placed, key=lambda p: (p[0] - c[1]) ** 2 + ((p[1] - c[0]) * 0.76) ** 2)[2] if placed else None
        run, cur = [], None
        for c in coords:
            z = zone_of(c)
            if z != cur and run:
                segments.append({"dir": f["properties"]["dir"], "zone": cur, "coords": run + [c]})
                run = []
            cur = z
            run.append(c)
        if len(run) > 1:
            segments.append({"dir": f["properties"]["dir"], "zone": cur, "coords": run})
    # Keep only the zones the route's path runs through, so the list matches the map.
    on_path = {sg["zone"] for sg in segments}
    dropped = [f"{z['zone']} ({z['area']})" for z in zones if z["zone"] not in on_path]
    if dropped: print(f"  {key}: not on the route's path, left out: zone {', '.join(dropped)}")
    zones = [z for z in zones if z["zone"] in on_path]
    out["routes"][key] = {
        "route": r["route"], "name": r["name"],
        "segments": segments,
        "zones": zones, "boundaries": (fares or {}).get("boundaries", []),
        "end_to_end_zones": min((fares or {}).get("end_to_end_zones") or len(zones), len(zones)),
    }
    placed = sum(len(z["stops"]) for z in zones); listed = sum(z["listed"] for z in zones)
    print(f"{key}: {len(shapes)} shapes, {len(zones)} zones, {placed}/{listed} zone stops placed")

(D / "personal_map.json").write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
print("wrote", D / "personal_map.json", (D / "personal_map.json").stat().st_size // 1024, "KB")
