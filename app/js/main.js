// Wiring: one shared selection state; every view re-renders from it.
import { loadData, METRICS, quantileFromBins } from "./data.js";
import { createMap } from "./map.js";
import { createHeatmap, hoursLabel } from "./heatmap.js";
import { createProfile } from "./profile.js";
import { createDist } from "./dist.js";
import { createDisruptions } from "./disruptions.js";
import { renderStories } from "./stories.js";
import { hideTip } from "./tooltip.js";

const MIN_ROUTE = 100;           // arrivals a route needs (in the selection) to be ranked
const MIN_ROUTE_AT_STOP = 20;
const MIN_KPI = 30;
const MIN_PROFILE_STOP = 15;     // arrivals a stop needs to appear on the route profile
const MIN_PROFILE_MILE = 200;    // ...a mile bucket in the all-routes profile
const MAX_MILE = 40;

const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

const state = { daytype: null, metric: "ontime", route: null, dir: null, stop: null, segment: null, hours: null, sort: "worst", view: "heat" };
let store, map, heat, profile, dist, disrupt, hoverR = null, hoverS = null;

// A selected stop wins over a selected stretch; both narrow "where".
const whereF = () => (state.stop != null ? { stop: state.stop } : state.segment ? { stops: state.segment.stops } : {});
const narrowWhere = () => state.stop != null || state.segment != null;

function set(patch) {
  Object.assign(state, patch);
  render();
  writeHash();
}

// ----------------------------------------------------------------------------- shareable links
// The selection lives in the URL hash, keyed by stable ids (route id, stop id), not array indexes,
// so a link keeps working after the data is rebuilt with more days.
//   #route=166&dir=1&stretch=11.2-16.8&hours=17-19&days=weekday&color=late10&sort=number&view=table&stop=19204

// A stretch = every stop of the route+direction between two distances (miles).
function makeSegment(route, dir, d0, d1) {
  if (route == null || dir == null) return null;
  const inside = store.routeStopList(route, dir).filter(p => p.dist >= d0 && p.dist <= d1);
  if (inside.length < 2) return null;
  return { dir, d0, d1, stops: new Set(inside.map(p => p.s)),
           from: store.stopLabel[inside[0].s], to: store.stopLabel[inside.at(-1).s] };
}

function stateToHash() {
  const p = new URLSearchParams();
  if (state.route != null) p.set("route", store.routes[state.route].id);
  if (state.dir != null) p.set("dir", state.dir);
  if (state.segment) p.set("stretch", `${state.segment.d0}-${state.segment.d1}`);
  if (state.stop != null) p.set("stop", store.stops.id[state.stop]);
  if (state.hours) p.set("hours", `${state.hours[0]}-${state.hours[1]}`);
  if (state.daytype != null) p.set("days", state.daytype === 0 ? "weekday" : "weekend");
  if (state.metric !== "ontime") p.set("color", state.metric);
  if (state.sort !== "worst") p.set("sort", state.sort);
  if (state.view !== "heat") p.set("view", state.view);
  return p.toString();
}

let lastHash = null;
function writeHash() {
  const h = stateToHash();
  if (h === lastHash) return;
  lastHash = h;
  history.replaceState(null, "", h ? `#${h}` : location.pathname + location.search);
}

function hashToState(hash) {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const next = { daytype: null, metric: "ontime", route: null, dir: null, stop: null, segment: null, hours: null, sort: "worst", view: "heat" };
  const r = store.routes.findIndex(x => x.id === p.get("route"));
  if (r >= 0) next.route = r;
  const dir = Number(p.get("dir"));
  if (next.route != null && (dir === 0 || dir === 1) && store.routeStopList(next.route, dir).length) next.dir = dir;
  const s = store.stops.id.indexOf(p.get("stop"));
  if (s >= 0) next.stop = s;
  const hm = /^(\d{1,2})-(\d{1,2})$/.exec(p.get("hours") || "");
  if (hm && +hm[1] <= +hm[2] && +hm[2] <= 23) next.hours = [+hm[1], +hm[2]];
  if (p.get("days") === "weekday") next.daytype = 0;
  if (p.get("days") === "weekend") next.daytype = 1;
  if (METRICS[p.get("color")]) next.metric = p.get("color");
  if (p.get("sort") === "number") next.sort = "number";
  if (p.get("view") === "table") next.view = "table";
  const sm = /^([\d.]+)-([\d.]+)$/.exec(p.get("stretch") || "");
  if (sm && next.route != null && next.stop == null) {
    const d = next.dir ?? defaultDir(next.route, next);
    next.segment = makeSegment(next.route, d, +sm[1], +sm[2]);
    if (next.segment) next.dir = d;
  }
  return next;
}

// Same rule the profile uses: the direction with more arrivals for the current days/hours.
function defaultDir(r, st) {
  const dirs = [0, 1].filter(d => store.routeStopList(r, d).length);
  let best = dirs[0], bestN = -1;
  for (const d of dirs) {
    const n = store.summary({ daytype: st.daytype, hours: st.hours, route: r, dir: d }).n;
    if (n > bestN) { bestN = n; best = d; }
  }
  return best;
}

function applyHash() {
  Object.assign(state, hashToState(location.hash));
  lastHash = stateToHash();
  render();
}

async function copyLink() {
  writeHash();
  const btn = $("f-copy");
  try {
    await navigator.clipboard.writeText(location.href);
    btn.textContent = "Link copied";
  } catch (_) {
    window.prompt("Copy this link:", location.href);
  }
  setTimeout(() => { btn.textContent = "Copy link"; }, 1600);
}

// ----------------------------------------------------------------------------- render

function render() {
  hideTip();
  syncControls();
  const base = { daytype: state.daytype };
  const full = { ...base, hours: state.hours, route: state.route, ...whereF() };

  const sum = store.summary(full);
  renderKpis(sum);
  renderScope();

  // Map: every filter except the stop itself (so the selected stop keeps its neighbours for context).
  const byStop = store.byStop({ ...base, hours: state.hours, route: state.route });
  const routeTotals = store.byRoute({ ...base, hours: state.hours, ...whereF() });
  map.update(state, byStop, routeTotals);

  // Heatmap: every filter except hours (it shows all hours; the window is drawn as a brush) and route
  // (the selected route is highlighted, not filtered, so you can compare it with the rest).
  const cells = store.byRouteHour({ ...base, ...whereF() });
  const m = METRICS[state.metric];
  const minN = narrowWhere() ? MIN_ROUTE_AT_STOP : MIN_ROUTE;
  let rows = [];
  for (let r = 0; r < store.nRoutes; r++) if (routeTotals.n[r] >= minN || r === state.route) rows.push(r);
  const val = r => (routeTotals.n[r] ? m.value(routeTotals.n[r], routeTotals.ok[r], routeTotals.l10[r], routeTotals.sum[r]) : NaN);
  if (state.sort === "worst") {
    const sign = m.better === "higher" ? 1 : -1;
    rows.sort((a, b) => sign * (val(a) - val(b)) || a - b);
  }
  heat.update({ state, rows, cells, totals: routeTotals });
  renderTable(rows, routeTotals);
  renderLegend();

  profile.update(profileData());

  // Distribution: the selection, compared with all routes for the same days and hours.
  const narrowed = state.route != null || narrowWhere();
  dist.update({
    sel: sum.bins,
    cmp: narrowed ? store.summary({ ...base, hours: state.hours }).bins : null,
    cmpLabel: "All routes, same days & hours",
  });

  disrupt.update(state);
}

// ----------------------------------------------------------------------------- profile data

function pointFrom(a, k, x, extra) {
  const NB = store.NB, off = k * NB, b = a.bins;
  let ok = 0, l10 = 0;
  for (const j of store.manifest.definitions.on_time.bins) ok += b[off + j];
  for (const j of store.manifest.definitions.late10.bins) l10 += b[off + j];
  return { x, n: a.n[k], ok, l10, sum: a.sum[k], med: quantileFromBins(b, 0.5, off), p90: quantileFromBins(b, 0.9, off), ...extra };
}

function profileData() {
  const base = { daytype: state.daytype, hours: state.hours };
  const tools = $("prof-tools");
  tools.replaceChildren();
  if (state.route == null) {
    $("prof-hint").textContent = "All routes together: typical delay by distance from the first stop, with the band reaching the delay that 9 in 10 buses beat. Select a route to see its stops.";
    const a = store.groupBins(base, MAX_MILE + 1, i => { const d = store.rowDist[i]; return d >= 0 ? Math.min(MAX_MILE, Math.floor(d)) : -1; });
    const points = [];
    for (let k = 0; k <= MAX_MILE; k++) if (a.n[k] >= MIN_PROFILE_MILE) points.push(pointFrom(a, k, k, {}));
    return { state, mode: "system", points };
  }
  const r = state.route;
  const dirs = [0, 1].filter(d => store.routeStopList(r, d).length);
  const aggs = {}, tot = {};
  for (const d of dirs) {
    aggs[d] = store.groupBins({ ...base, route: r, dir: d }, store.nStops, i => store.S[i]);
    tot[d] = aggs[d].n.reduce((x, y) => x + y, 0);
  }
  const dir = dirs.includes(state.dir) ? state.dir : dirs.slice().sort((p, q) => tot[q] - tot[p])[0];
  if (dir == null) return { state, mode: "route", points: [] };
  const list = store.routeStopList(r, dir), a = aggs[dir];
  const towards = d => store.stopLabel[store.routeStopList(r, d).at(-1).s];

  if (dirs.length > 1) {
    const segEl = el("div", "seg small");
    segEl.setAttribute("role", "radiogroup"); segEl.setAttribute("aria-label", "Direction");
    for (const d of dirs) {
      const b = el("button", null, `To ${towards(d)}`);
      b.setAttribute("role", "radio"); b.setAttribute("aria-checked", String(d === dir)); b.type = "button";
      b.addEventListener("click", () => set({ dir: d, segment: null }));
      segEl.append(b);
    }
    tools.append(segEl);
  }
  $("prof-hint").textContent = "Typical delay at each stop, in order, with the band reaching the delay that 9 in 10 buses beat. Drag across the chart to pick a stretch of the route.";
  const points = list.filter(({ s }) => a.n[s] >= MIN_PROFILE_STOP)
    .map(({ s, dist }) => pointFrom(a, s, dist, { s, label: store.stopLabel[s] }));
  return { state, mode: "route", points, dir, ends: [store.stopLabel[list[0].s], towards(dir)] };
}

function renderKpis(s) {
  const box = $("kpis");
  box.replaceChildren();
  const enough = s.n >= MIN_KPI;
  const pct = x => (enough ? Math.round((100 * x) / s.n) : null);
  const mins = v => (enough ? Math.abs(v).toFixed(1) : null);
  const tile = (label, value, unit, foot) => {
    const t = el("div", "kpi");
    t.append(el("div", "label", label));
    const v = el("div", "value", value ?? "–");
    if (value != null && unit) v.append(el("small", null, unit));
    t.append(v, el("div", "foot", value == null ? "Too few arrivals" : foot));
    box.append(t);
  };
  tile("On time", pct(s.ok), "%", "1 min early to 5 min late");
  tile("More than 10 min late", pct(s.l10), "%", "Share of arrivals");
  tile("Typical delay", mins(s.median), s.median < 0 ? "min early" : "min late", "Median, approximate");
  tile("Leave a buffer of", mins(Math.max(0, s.p90)), "min", "9 in 10 buses arrive within this");
  tile("Arrivals observed", enough || s.n ? fmtCount(s.n) : null, "", "Bus × stop arrivals in selection");
}

const fmtCount = n => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : n.toLocaleString());

function renderScope() {
  const parts = [];
  parts.push(state.route != null ? `Route ${store.routeLabel[state.route]}` : "All routes");
  if (state.stop != null) parts.push(`at ${store.stopLabel[state.stop]}`);
  else if (state.segment) parts.push(`${state.segment.from} → ${state.segment.to}`);
  parts.push(state.daytype == null ? "all days" : state.daytype === 0 ? "weekdays" : "weekends");
  parts.push(state.hours ? hoursLabel(state.hours) : "all hours");
  $("scope").textContent = `Showing: ${parts.join(" · ")}`;
}

function renderLegend() {
  const m = METRICS[state.metric], box = $("legend");
  box.replaceChildren(el("div", "title", `${m.label} · better → worse`));
  const row = el("div", "row");
  m.legend.forEach((t, k) => {
    const sw = el("div", "sw");
    const i = el("i"); i.style.background = `var(--seq-${k})`;
    sw.append(i, el("span", null, t));
    row.append(sw);
  });
  const sw = el("div", "sw");
  const i = el("i"); i.style.background = "var(--nodata)"; i.style.opacity = "0.6";
  sw.append(i, el("span", null, "too few"));
  row.append(sw);
  box.append(row);
}

function renderTable(rows, t) {
  const wrap = $("table");
  $("heat").hidden = state.view !== "heat";
  wrap.hidden = state.view !== "table";
  if (state.view !== "table") return;
  const tbl = el("table");
  const thead = el("thead"), hr = el("tr");
  [["Route", ""], ["Name", ""], ["Arrivals", "num"], ["On time", "num"], ["> 10 min late", "num"], ["Avg delay", "num"]]
    .forEach(([h, c]) => hr.append(el("th", c, h)));
  thead.append(hr);
  const tb = el("tbody");
  for (const r of rows) {
    const n = t.n[r], tr = el("tr", r === state.route ? "sel" : "");
    tr.tabIndex = 0;
    tr.append(el("td", null, store.routes[r].short), el("td", null, store.routes[r].long),
      el("td", "num", n.toLocaleString()),
      el("td", "num", n ? `${Math.round((100 * t.ok[r]) / n)}%` : "–"),
      el("td", "num", n ? `${Math.round((100 * t.l10[r]) / n)}%` : "–"),
      el("td", "num", n ? `${(t.sum[r] / n / 60).toFixed(1)} min` : "–"));
    tr.addEventListener("click", () => onRoute(r));
    tr.addEventListener("keydown", e => { if (e.key === "Enter") onRoute(r); });
    tb.append(tr);
  }
  tbl.append(thead, tb);
  wrap.replaceChildren(tbl);
}

// ----------------------------------------------------------------------------- controls

function syncControls() {
  const seg = (id, v) => $(id).querySelectorAll("button").forEach(b => b.setAttribute("aria-checked", String(b.dataset.v === v)));
  seg("f-daytype", state.daytype == null ? "all" : String(state.daytype));
  seg("f-sort", state.sort);
  seg("f-view", state.view);
  $("f-metric").value = state.metric;
  const inp = $("f-route");
  if (document.activeElement !== inp) inp.value = state.route != null ? store.routeLabel[state.route] : "";

  const chips = $("chips");
  chips.replaceChildren();
  const chip = (label, value, clear) => {
    const c = el("span", "chip");
    c.append(el("span", null, `${label} `));
    c.lastChild.append(el("b", null, value));
    const x = el("button", null, "×");
    x.type = "button"; x.setAttribute("aria-label", `Clear ${label.toLowerCase()}`);
    x.addEventListener("click", clear);
    c.append(x);
    chips.append(c);
  };
  if (state.hours) chip("Hours", hoursLabel(state.hours), () => set({ hours: null }));
  if (state.stop != null) chip("Stop", store.stopLabel[state.stop], () => set({ stop: null }));
  if (state.segment) chip("Stretch", `${state.segment.from} → ${state.segment.to}`, () => set({ segment: null }));
}

function bindSeg(id, fn) {
  $(id).addEventListener("click", e => { const b = e.target.closest("button"); if (b) fn(b.dataset.v); });
}

const onRoute = r => set({ route: state.route === r ? null : r, dir: null, segment: null });
const onStop = s => set({ stop: state.stop === s ? null : s });
function onRouteHover(r) {
  if (r === hoverR) return;
  hoverR = r;
  map.hoverRoute(r);
  heat.hoverRoute(r);
}
function onStopHover(s) {
  if (s === hoverS) return;
  hoverS = s;
  map.hoverStop(s);
  profile.hoverStop(s);
}

function bindControls() {
  bindSeg("f-daytype", v => set({ daytype: v === "all" ? null : Number(v) }));
  bindSeg("f-sort", v => set({ sort: v }));
  bindSeg("f-view", v => set({ view: v }));
  $("f-metric").addEventListener("change", e => set({ metric: e.target.value }));
  $("f-copy").addEventListener("click", copyLink);
  $("f-reset").addEventListener("click", () => set({ daytype: null, route: null, dir: null, stop: null, segment: null, hours: null }));

  const list = $("route-list");
  store.routeLabel.forEach(l => { const o = document.createElement("option"); o.value = l; list.append(o); });
  const inp = $("f-route");
  const pick = () => {
    const v = inp.value.trim().toLowerCase();
    if (!v) return set({ route: null });
    let r = store.routeLabel.findIndex(l => l.toLowerCase() === v);
    if (r < 0) r = store.routes.findIndex(x => x.short.toLowerCase() === v || x.id.toLowerCase() === v);
    if (r < 0) r = store.routeLabel.findIndex(l => l.toLowerCase().includes(v));
    if (r >= 0) { inp.blur(); set({ route: r }); }
  };
  inp.addEventListener("change", pick);
  inp.addEventListener("keydown", e => { if (e.key === "Enter") pick(); if (e.key === "Escape") { inp.value = ""; set({ route: null }); } });
}

function renderStatic() {
  const m = store.manifest, d = m.dates.filter(x => !x.partial);
  const fmt = s => new Date(`${s}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  $("coverage").textContent =
    `NJ Transit buses, ${fmt(m.dates[0].date)}–${fmt(m.dates.at(-1).date)} ${m.dates.at(-1).date.slice(0, 4)}: ` +
    `${fmtCount(m.counts.arrivals)} observed arrivals at ${m.counts.stops.toLocaleString()} stops on ${m.counts.routes} routes. ` +
    `${d.length} full days (${d.map(x => x.dow.slice(0, 3)).join(", ")}).`;
  const partial = m.dates.filter(x => x.partial).map(x => `${x.dow} ${fmt(x.date)}`);
  const notes = $("notes");
  notes.replaceChildren(
    el("p", null, "Arrival times are inferred from NJ Transit's real-time feed: a stop drops out of the feed once the bus passes it. The last prediction before that is taken as the actual arrival."),
    el("p", null, "On time means 1 minute early to 5 minutes late. Hours are the scheduled arrival time. Stops and cells with fewer than 30 arrivals are not rated (15 for stops when one route is selected), and routes need 100 arrivals in the selection to be listed (20 at a single stop). Typical delay and the buffer are interpolated from delay bands, so they are approximate."),
    el("p", null, `Partial days included in the totals: ${partial.join(", ") || "none"}. Only one weekend has been recorded so far. Source: NJ Transit developer API (GTFS-Realtime), export ${m.export}.`),
  );
}

// ----------------------------------------------------------------------------- boot

async function boot() {
  try {
    store = await loadData("data/");
  } catch (err) {
    $("coverage").textContent = `Could not load data: ${err.message}. Run scripts/build_data.py, then serve the app/ folder over HTTP.`;
    throw err;
  }
  renderStatic();
  const handlers = { onRoute, onStop, onRouteHover, onStopHover, onHours: h => set({ hours: h }),
                     onSegment: seg => set({ segment: seg ? makeSegment(state.route, seg.dir, seg.d0, seg.d1) : null, stop: null,
                                             ...(seg ? { dir: seg.dir } : {}) }),
                     onPickRoute: r => { if (state.route !== r) set({ route: r, dir: null, segment: null }); } };
  map = await createMap($("map"), store, handlers);
  heat = createHeatmap($("heat"), store, handlers);
  profile = createProfile($("profile"), store, handlers);
  dist = createDist($("dist"), $("dist-legend"), $("dist-numbers"), handlers);
  disrupt = createDisruptions({ timeline: $("timeline"), rank: $("cx-rank"), list: $("cx-list"), summary: $("dis-summary") }, store, handlers);
  bindControls();
  renderStories($("stories"), store);
  applyHash();                                     // a shared link restores its selection
  window.addEventListener("hashchange", () => { if (location.hash.replace(/^#/, "") !== lastHash) applyHash(); });
  window.__app = { store, state, set, map, profile, dist };          // for debugging in the console
}

boot();
