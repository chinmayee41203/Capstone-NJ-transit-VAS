// "Start with a question": three guided explorations. Each one computes its finding live from the
// loaded data (so the numbers stay right when the data is rebuilt), lists the clicks that get you
// there, and has a "Show me" button that opens that exact view (via the shareable link).
import { quantileFromBins } from "./data.js";

const pct = (x, n) => (n ? Math.round((100 * x) / n) : 0);

function rushStory(S) {
  const f = (h) => S.summary({ daytype: 0, hours: h });
  const am = f([7, 9]), pm = f([17, 19]);
  const t = S.byRoute({ daytype: 0, hours: [17, 19] }), a = S.byRoute({ daytype: 0, hours: [7, 9] });
  let worst = -1;
  for (let r = 0; r < S.nRoutes; r++) if (t.n[r] >= 1500 && (worst < 0 || t.ok[r] / t.n[r] < t.ok[worst] / t.n[worst])) worst = r;
  const w = S.routes[worst];
  return {
    q: "When is the bus least reliable?",
    finding: `On weekdays from 5 to 8 PM, ${pct(pm.ok, pm.n)}% of arrivals are on time and ${pct(pm.l10, pm.n)}% are more than 10 minutes late. ` +
      `In the 7–10 AM rush it's ${pct(am.ok, am.n)}% and ${pct(am.l10, am.n)}%. ` +
      `The worst busy route at that time is ${w.short} (${w.long}): ${pct(t.ok[worst], t.n[worst])}% on time, against ${pct(a.ok[worst], a.n[worst])}% in the morning.`,
    steps: ["Choose Weekdays.", "In “When”, drag across 5 PM to 8 PM on the hour axis.",
            "Keep “Worst first”: the top rows are the worst evening routes.", `Click route ${w.short} to see it on the map and along its stops.`],
    hash: `days=weekday&hours=17-19&route=${encodeURIComponent(w.id)}`,
    target: "heat-title",
  };
}

function stretchStory(S) {
  // Busiest routes: find the ~3-mile window where typical (median) delay grows the most.
  const tot = S.byRoute({ daytype: 0 });
  let best = null;
  for (let r = 0; r < S.nRoutes; r++) {
    if (tot.n[r] < 20000) continue;
    for (const dir of [0, 1]) {
      const list = S.routeStopList(r, dir);
      if (list.length < 15) continue;
      const g = S.groupBins({ daytype: 0, route: r, dir }, S.nStops, i => S.S[i]);
      const P = list.filter(p => g.n[p.s] >= 15).map(p => ({ ...p, med: quantileFromBins(g.bins, 0.5, p.s * S.NB) }));
      for (let i = 0, j = 0; i < P.length; i++) {
        while (j < P.length && P[j].dist - P[i].dist < 3) j++;
        if (j >= P.length) break;
        const gain = P[j].med - P[i].med;
        if (!best || gain > best.gain) best = { r, dir, from: P[i], to: P[j], gain };
      }
    }
  }
  if (!best) return null;
  const { r, dir, from, to } = best;
  const d0 = Math.floor(from.dist * 10) / 10, d1 = Math.ceil(to.dist * 10) / 10;
  const stops = new Set(S.routeStopList(r, dir).filter(p => p.dist >= d0 && p.dist <= d1).map(p => p.s));
  const whole = S.summary({ daytype: 0, route: r, dir });
  const am = S.summary({ daytype: 0, hours: [6, 9], route: r, stops }), pm = S.summary({ daytype: 0, hours: [15, 18], route: r, stops });
  const worse = am.ok / am.n < pm.ok / pm.n ? { s: am, h: [6, 9], label: "6–10 AM", phrase: "between 6 and 10 AM" } : { s: pm, h: [15, 18], label: "3–7 PM", phrase: "between 3 and 7 PM" };
  const sharing = S.byRoute({ daytype: 0, stops });
  let nShare = 0;
  for (let k = 0; k < S.nRoutes; k++) if (k !== r && sharing.n[k] >= 200) nShare++;
  const rt = S.routes[r], toward = S.stopLabel[S.routeStopList(r, dir).at(-1).s];
  return {
    q: "Where along a route does the delay build up?",
    finding: `On route ${rt.short} toward ${toward}, typical delay grows from ${from.med.toFixed(0)} min at ${S.stopLabel[from.s]} ` +
      `to ${to.med.toFixed(0)} min at ${S.stopLabel[to.s]}, just ${(to.dist - from.dist).toFixed(1)} miles later. ` +
      `On weekdays ${worse.phrase}, only ${pct(worse.s.ok, worse.s.n)}% of arrivals on that stretch are on time ` +
      `(${pct(whole.ok, whole.n)}% for the route as a whole), and ${nShare} other routes share it.`,
    steps: [`Select route ${rt.short}.`, `In “Along the route”, choose “To ${toward}”.`,
            "Drag across the part of the chart where the line climbs.", `Drag ${worse.label} on the hour axis in “When”.`,
            "The heatmap now lists every route that uses that stretch."],
    hash: `route=${encodeURIComponent(rt.id)}&dir=${dir}&stretch=${d0}-${d1}&days=weekday&hours=${worse.h[0]}-${worse.h[1]}`,
    target: "prof-title",
  };
}

function cancelStory(S) {
  const cx = S.alerts.filter(a => a.cat === "cancellation");
  const dow = s => new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10))).getUTCDay();
  const hr = s => +s.slice(11, 13);
  const rush = h => (h >= 5 && h <= 9) || (h >= 15 && h <= 19);
  const wk = cx.filter(a => ![0, 6].includes(dow(a.when)));
  const nRush = wk.filter(a => rush(hr(a.when))).length;
  const all = S.summary({ daytype: 0 }).n;
  const rushN = S.summary({ daytype: 0, hours: [5, 9] }).n + S.summary({ daytype: 0, hours: [15, 19] }).n;
  const by = new Map();
  for (const a of cx) for (const r of a.routes) by.set(r, (by.get(r) || 0) + 1);
  let top = null;
  for (const [r, c] of by) {
    const trips = S.routes[r].trips, rate = c / (trips + c);
    if (trips >= 30 && (!top || rate > top.rate)) top = { r, c, trips, rate };
  }
  const causes = new Map();
  for (const a of wk) causes.set(a.cause || "no reason given", (causes.get(a.cause || "no reason given") || 0) + 1);
  const [topCause, topCauseN] = [...causes.entries()].sort((x, y) => y[1] - x[1])[0] || ["", 0];
  const sysRate = cx.length / (S.routes.reduce((s, x) => s + x.trips, 0) + cx.length);
  const t = S.routes[top.r];
  return {
    q: "Which trips get cancelled?",
    finding: `${nRush} of ${wk.length} weekday cancellations (${pct(nRush, wk.length)}%) fell in the rush hours (5–10 AM and 3–8 PM), ` +
      `which carry ${pct(rushN, all)}% of arrivals. ${pct(topCauseN, wk.length)}% cite ${topCause}. ` +
      `The highest rate is on route ${t.short} (${t.long}): ${top.c} of about ${top.trips + top.c} trips, roughly 1 in ${Math.round(1 / top.rate)}, ` +
      `against about ${(1000 * sysRate).toFixed(0)} in 1,000 across the system.`,
    steps: ["Scroll to “Disruptions”.", "Choose Weekdays: the orange dots bunch up at the morning and evening rush.",
            "Drag 3 PM to 8 PM on the hour axis in “When”: the ranking and the list follow.",
            "Click a route in “Most cancelled trips” to see how reliable it is the rest of the time."],
    hash: "days=weekday",
    target: "dis-title",
  };
}

export function renderStories(container, S) {
  const stories = [rushStory(S), stretchStory(S), cancelStory(S)].filter(Boolean);
  const grid = container.querySelector(".story-grid");
  grid.replaceChildren();
  stories.forEach((s, i) => {
    const card = document.createElement("article");
    card.className = "story";
    const n = document.createElement("div"); n.className = "story-n"; n.textContent = `${i + 1}`;
    const h = document.createElement("h3"); h.textContent = s.q;
    const p = document.createElement("p"); p.className = "story-finding"; p.textContent = s.finding;
    const det = document.createElement("details");
    const sum = document.createElement("summary"); sum.textContent = "How to get there yourself";
    const ol = document.createElement("ol");
    for (const st of s.steps) { const li = document.createElement("li"); li.textContent = st; ol.append(li); }
    det.append(sum, ol);
    const actions = document.createElement("div"); actions.className = "story-actions";
    const go = document.createElement("button"); go.type = "button"; go.className = "btn-primary"; go.textContent = "Show me";
    go.addEventListener("click", () => {
      if (location.hash.slice(1) !== s.hash) location.hash = s.hash;   // hashchange -> applyHash() in main.js
      setTimeout(() => document.getElementById(s.target)?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
    });
    const link = document.createElement("a"); link.href = `#${s.hash}`; link.textContent = "Link to this view";
    link.className = "story-link";
    actions.append(go, link);
    card.append(n, h, p, det, actions);
    grid.append(card);
  });
  return stories;
}
