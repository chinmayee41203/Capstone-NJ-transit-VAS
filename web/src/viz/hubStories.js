// Hub-wise guided questions: the questions a traveller at one hub would ask, answered live from the data.
// A hub's area = every stop within RADIUS metres of the terminal.
import { quantileFromBins } from "./data.js";

const RADIUS = 500;
export const HUB_AREAS = [
  { key: "jsq", name: "Journal Square", area: "Jersey City", lat: 40.7331, lon: -74.0629, words: /journal s(q|quare)/i },
  { key: "hob", name: "Hoboken Terminal", area: "Hoboken", lat: 40.7350, lon: -74.0275, words: /hoboken/i },
  { key: "pabt", name: "Port Authority", area: "New York", lat: 40.7569, lon: -73.9906, words: /pabt|port authority|new york/i },
  { key: "npk", name: "Newark Penn", area: "Newark", lat: 40.7347, lon: -74.1644, words: /newark/i },
  { key: "sec", name: "Secaucus Junction", area: "Secaucus", lat: 40.7612, lon: -74.0758, words: /secaucus/i },
];

const pct = (x, n) => (n ? Math.round((100 * x) / n) : 0);
const lateBy = (m) => { const v = Math.round(m); return v === 0 ? "on time" : v < 0 ? `${-v} min early` : `${v} min late`; };
const hourLong =(h) => `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`;

function meters(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180, a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 +
    Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(a));
}

export function hubStops(S, hub) {
  const set = new Set();
  for (let s = 0; s < S.nStops; s++) if (meters(S.stops.lat[s], S.stops.lon[s], hub.lat, hub.lon) <= RADIUS) set.add(s);
  return set;
}

function busiestStop(S, stops) {
  const by = S.byStop({ stops });
  let best = -1;
  for (const s of stops) if (best < 0 || by.n[s] > by.n[best]) best = s;
  return best;
}

// 1. Which buses at the hub are least reliable in the evening rush?
function eveningRoutes(S, hub, stops, link) {
  const f = { daytype: 0, hours: [16, 18], stops };
  const t = S.byRoute(f), pm = S.summary(f), am = S.summary({ daytype: 0, hours: [6, 8], stops });
  const rs = [];
  for (let r = 0; r < S.nRoutes; r++) if (t.n[r] >= 200) rs.push(r);
  if (!rs.length || pm.n < 300) return null;
  rs.sort((a, b) => t.ok[a] / t.n[a] - t.ok[b] / t.n[b]);
  const w = rs[0], b = rs.at(-1), name = (r) => `${S.routes[r].short} (${S.routes[r].long})`;
  return {
    q: `Which buses at ${hub.name} are least reliable in the evening rush?`,
    finding: `On weekdays from 4 to 7 PM, ${pct(pm.ok, pm.n)}% of arrivals at ${hub.name} stops are on time (${pct(am.ok, am.n)}% in the 6–9 AM rush). ` +
      `Least reliable: route ${name(w)} at ${pct(t.ok[w], t.n[w])}% on time.` +
      (rs.length > 1 ? ` Most reliable: route ${name(b)} at ${pct(t.ok[b], t.n[b])}%.` : ""),
    steps: ["Choose Weekdays.", "Drag 4 PM to 7 PM on the hour axis in “When”.", `Click the busiest stop at ${hub.name} on the map.`,
            "With “Worst first”, the top rows of the heatmap are the least reliable routes at that stop."],
    hash: `days=weekday&hours=16-18&${link}`,
    target: "heat-title",
  };
}

// 2. When is the best and worst time to catch a bus at the hub?
function bestWorstHour(S, hub, stops, link) {
  const g = S.group({ daytype: 0, stops }, 24, (i) => S.H[i]);
  const hours = [];
  for (let h = 5; h <= 22; h++) if (g.n[h] >= 300) hours.push(h);
  if (hours.length < 3) return null;
  hours.sort((a, b) => g.ok[a] / g.n[a] - g.ok[b] / g.n[b]);
  const worst = hours[0], best = hours.at(-1);
  return {
    q: `When is the best and the worst time to catch a bus at ${hub.name}?`,
    finding: `On weekdays, buses at ${hub.name} are most reliable around ${hourLong(best)} (${pct(g.ok[best], g.n[best])}% on time) ` +
      `and least reliable around ${hourLong(worst)} (${pct(g.ok[worst], g.n[worst])}% on time, ${pct(g.l10[worst], g.n[worst])}% more than 10 minutes late).`,
    steps: ["Choose Weekdays.", `Click the busiest stop at ${hub.name} on the map.`,
            `Drag across ${hourLong(worst)} on the hour axis in “When” to see every route at that hour.`],
    hash: `days=weekday&hours=${worst}-${worst}&${link}`,
    target: "heat-title",
  };
}

// 3. Where do buses heading to the hub lose the most time?
function headingInStretch(S, hub, stops) {
  const routes = new Set();
  for (const s of stops) for (const r of S.routesAtStop[s]) routes.add(r);
  const tot = S.byRoute({ daytype: 0 });
  let best = null;
  for (const r of routes) {
    if (tot.n[r] < 3000) continue;
    for (const dir of [0, 1]) {
      const list = S.routeStopList(r, dir);
      if (list.length < 12) continue;
      const maxD = list.at(-1).dist;
      const hubAt = Math.max(-1, ...list.filter((p) => stops.has(p.s)).map((p) => p.dist));
      if (hubAt < 0.6 * maxD) continue;                                                // heading TO the hub
      const g = S.groupBins({ daytype: 0, route: r, dir }, S.nStops, (i) => S.S[i]);
      // Only stops most trips serve: a once-a-day variant stop can't speak for the route.
      const busiest = Math.max(0, ...list.map((p) => g.n[p.s]));
      const P = list.filter((p) => g.n[p.s] >= Math.max(15, 0.25 * busiest)).map((p) => ({ ...p, med: quantileFromBins(g.bins, 0.5, p.s * S.NB) }));
      for (let i = 0, j = 0; i < P.length; i++) {
        while (j < P.length && P[j].dist - P[i].dist < 2) j++;
        if (j >= P.length) break;
        if (P[i].med < -1) continue;                     // starting early is catching up, not losing time
        if (P[j].dist - P[i].dist > 3) continue;         // express runs with no stops for miles: not a "stretch"
        if (P[j].dist > hubAt || stops.has(P[i].s)) continue;   // the stretch must lie on the way in, before the hub
        if (hubAt - P[i].dist > 6) continue;             // and near it: a Newark rider doesn't care about Freehold
        const gain = P[j].med - P[i].med;
        if (!best || gain > best.gain) best = { r, dir, from: P[i], to: P[j], gain };
      }
    }
  }
  if (!best || best.gain < 1) return null;
  const { r, dir, from, to } = best;
  const d0 = Math.floor(from.dist * 10) / 10, d1 = Math.ceil(to.dist * 10) / 10;
  return {
    q: `Where do buses heading to ${hub.name} lose the most time?`,
    finding: `On route ${S.routes[r].short} toward ${hub.name}, the typical bus goes from ${lateBy(from.med)} at ${S.stopLabel[from.s]} ` +
      `to ${lateBy(to.med)} at ${S.stopLabel[to.s]}, ${(to.dist - from.dist).toFixed(1)} miles later (weekdays).`,
    steps: [`Select route ${S.routes[r].short}.`, `In “Along the route”, choose the direction toward ${hub.area}.`,
            "Drag across the part of the chart where the line climbs."],
    hash: `route=${encodeURIComponent(S.routes[r].id)}&dir=${dir}&stretch=${d0}-${d1}&days=weekday`,
    target: "prof-title",
  };
}

// 4. How often are trips to or from the hub cancelled?
function hubCancellations(S, hub, stops) {
  const routes = new Set();
  for (const s of stops) for (const r of S.routesAtStop[s]) routes.add(r);
  const cx = S.alerts.filter((a) => a.cat === "cancellation" && a.routes.some((r) => routes.has(r)) &&
    (hub.words.test(a.origin || "") || hub.words.test(a.dest || "")));
  const rush = (s) => { const h = +s.slice(11, 13); return (h >= 6 && h <= 9) || (h >= 16 && h <= 19); };
  const byRoute = new Map();
  for (const a of cx) for (const r of a.routes) if (routes.has(r)) byRoute.set(r, (byRoute.get(r) || 0) + 1);
  const top = [...byRoute.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  const causes = new Map();
  for (const a of cx) causes.set(a.cause || "no reason given", (causes.get(a.cause || "no reason given") || 0) + 1);
  const topCause = [...causes.entries()].sort((a, b) => b[1] - a[1])[0];
  return {
    q: `How often are trips to or from ${hub.name} cancelled?`,
    finding: cx.length
      ? `NJ Transit announced ${cx.length} cancelled trip${cx.length > 1 ? "s" : ""} starting or ending at ${hub.name} over the whole period, ` +
        `${pct(cx.filter((a) => rush(a.when)).length, cx.length)}% of them in the rush hours. Most affected: ${top.map(([r, n]) => `route ${S.routes[r].short} (${n})`).join(", ")}. ` +
        `Most common reason: ${topCause[0]}.`
      : `NJ Transit announced no cancelled trips starting or ending at ${hub.name} over the whole period.`,
    steps: ["Scroll to “Disruptions”.", top.length ? `Click route ${S.routes[top[0][0]].short} in “Most cancelled trips”.` : "Choose Weekdays.",
            "The cancelled-trip list shows each dropped departure and the reason."],
    hash: top.length ? `days=weekday&route=${encodeURIComponent(S.routes[top[0][0]].id)}` : "days=weekday",
    target: "dis-title",
  };
}

export function buildHubStories(S, key) {
  const hub = HUB_AREAS.find((h) => h.key === key);
  if (!hub) return [];
  const stops = hubStops(S, hub);
  if (!stops.size) return [];
  const busy = busiestStop(S, stops);
  const link = busy >= 0 ? `stop=${encodeURIComponent(S.stops.id[busy])}` : "";
  return [eveningRoutes(S, hub, stops, link), bestWorstHour(S, hub, stops, link), headingInStretch(S, hub, stops), hubCancellations(S, hub, stops)]
    .filter(Boolean);
}
