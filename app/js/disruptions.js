// "Disruptions": a real-time timeline of the collection window, with
//   - reliability by hour (same color scale as the map and heatmap),
//   - cancelled trips (dots at the announced departure time),
//   - delay alerts and detours (bars spanning the time the alert was published),
// plus a ranking of routes by cancellations and a list of cancelled trips.
import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm";
import { METRICS } from "./data.js";
import { showTip, hideTip } from "./tooltip.js";
import { hourLabel } from "./heatmap.js";

const LABEL_W = 112, RIGHT = 8, AXIS_H = 26, STRIP_H = 16, DOT_LANE = 11, SPAN_LANE = 9, ROW_PAD = 10;
const MIN_CELL = 30, MAX_LANES = 8, MAX_DOT_LANES = 6;

const pad2 = n => String(n).padStart(2, "0");
const ymd = s => s.slice(0, 10).split("-").map(Number);
const dayMs = s => { const [y, m, d] = ymd(s); return Date.UTC(y, m - 1, d); };
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const dayName = s => DOW[new Date(dayMs(s)).getUTCDay()];
const fmtDay = s => { const [, m, d] = ymd(s); return `${dayName(s)} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${d}`; };
const fmtTime = s => { const h = +s.slice(11, 13), mi = s.slice(14, 16); return `${h % 12 || 12}:${mi} ${h < 12 ? "AM" : "PM"}`; };

export function createDisruptions(els, store, handlers) {
  const { timeline, rank, list, summary } = els;
  const man = store.manifest;
  const t0 = dayMs(man.collection_local[0]);
  // Hours since the start of the first collection day (wall clock; no time-zone conversion needed).
  const toH = s => (dayMs(s) - t0) / 3.6e6 + +s.slice(11, 13) + +s.slice(14, 16) / 60;
  const endH = toH(man.collection_local[1].replace(" ", "T"));
  const nDays = Math.ceil(endH / 24);
  const days = d3.range(nDays).map(i => { const d = new Date(t0 + i * 864e5); return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`; });
  const isWeekend = s => [0, 6].includes(new Date(dayMs(s)).getUTCDay());
  const calIdx = new Map(man.cal_dates.map(c => [c.date, c.idx]));

  const cancels = store.alerts.filter(a => a.cat === "cancellation").map(a => ({ ...a, h: toH(a.when) }));
  const spans = store.alerts.filter(a => a.cat === "delay" || a.cat === "detour")
    .map(a => ({ ...a, h0: Math.max(0, toH(a.start)), h1: Math.min(endH, Math.max(toH(a.end), toH(a.start) + 0.25)) }))
    .filter(a => a.h1 > 0 && a.h0 < endH);
  const seq = () => [0, 1, 2, 3, 4].map(k => getComputedStyle(timeline).getPropertyValue(`--seq-${k}`).trim());
  let last = null, lastW = 0;

  // Which cancellations pass the day-type / hours filters (route is handled separately).
  const passTime = (s, state) => {
    const date = s.slice(0, 10), hr = +s.slice(11, 13);
    if (state.daytype != null && isWeekend(date) !== (state.daytype === 1)) return false;
    if (state.hours && (hr < state.hours[0] || hr > state.hours[1])) return false;
    return true;
  };
  const onRoute = (a, r) => r == null || a.routes.includes(r);

  function lanes(items, x0, x1, gapPx, maxLanes) {
    const ends = [];
    for (const it of items.slice().sort((a, b) => x0(a) - x0(b))) {
      let lane = ends.findIndex(e => e + gapPx <= x0(it));
      if (lane < 0) lane = ends.length < maxLanes ? ends.length : ends.indexOf(Math.min(...ends));
      ends[lane] = x1(it);
      it.lane = lane;
    }
    return Math.max(1, ends.length);
  }

  function drawTimeline(state) {
    const root = d3.select(timeline);
    root.selectAll("*").remove();
    const width = timeline.clientWidth;
    if (width < 200) return;
    const m = METRICS[state.metric], colors = seq(), r = state.route;
    const x = d3.scaleLinear().domain([0, nDays * 24]).range([LABEL_W, width - RIGHT]);

    const cx = cancels.filter(a => onRoute(a, r));
    const dl = spans.filter(a => a.cat === "delay" && onRoute(a, r));
    const dt = spans.filter(a => a.cat === "detour" && onRoute(a, r));
    const nC = lanes(cx, a => x(a.h) - 5, a => x(a.h) + 5, 1, MAX_DOT_LANES);
    const nD = lanes(dl, a => x(a.h0), a => x(a.h1), 3, MAX_LANES);
    const nT = lanes(dt, a => x(a.h0), a => x(a.h1), 3, MAX_LANES);

    const rows = [
      { key: "strip", label: r == null ? "All routes" : `Route ${store.routes[r].short}`, sub: m.label, h: STRIP_H },
      { key: "cancel", label: "Cancelled trips", sub: `${cx.length} announced`, h: nC * DOT_LANE },
      { key: "delay", label: "Delay alerts", sub: `${dl.length}`, h: nD * SPAN_LANE },
      { key: "detour", label: "Detours", sub: `${dt.length}`, h: nT * SPAN_LANE },
    ];
    let yy = AXIS_H;
    for (const row of rows) { row.y = yy; yy += row.h + ROW_PAD * 2; }
    const H = yy;
    const svg = root.append("svg").attr("width", width).attr("height", H)
      .attr("role", "img").attr("aria-label", "Timeline of reliability, cancellations, delay alerts and detours");

    // Day bands + labels
    const dayG = svg.append("g");
    days.forEach((d, i) => {
      const xa = x(i * 24), xb = x((i + 1) * 24);
      if (isWeekend(d)) dayG.append("rect").attr("class", "weekend").attr("x", xa).attr("width", xb - xa).attr("y", AXIS_H - 4).attr("height", H - AXIS_H + 4);
      dayG.append("line").attr("class", "daysep").attr("x1", xa).attr("x2", xa).attr("y1", 4).attr("y2", H);
      dayG.append("text").attr("class", "daylab").attr("x", xa + 4).attr("y", 14).text(fmtDay(d));
      for (const hh of [6, 12, 18]) dayG.append("line").attr("class", "hourtick").attr("x1", x(i * 24 + hh)).attr("x2", x(i * 24 + hh)).attr("y1", AXIS_H - 6).attr("y2", AXIS_H - 2);
    });

    // Row labels
    for (const row of rows) {
      const g = svg.append("g").attr("transform", `translate(0,${row.y + ROW_PAD})`);
      g.append("text").attr("class", "rowlab").attr("x", 0).attr("y", Math.min(row.h, 14) / 2).attr("dy", "0.1em").text(row.label);
      g.append("text").attr("class", "rowsub").attr("x", 0).attr("y", Math.min(row.h, 14) / 2 + 12).text(row.sub);
    }

    // Strip: reliability per calendar hour
    const agg = store.timeAgg(r);
    const sRow = rows[0], cw = (x(1) - x(0));
    const cells = [];
    days.forEach((d, i) => {
      const t = calIdx.get(d);
      if (t == null) return;
      for (let h = 0; h < 24; h++) {
        const k = t * 24 + h, n = agg.n[k];
        if (n >= MIN_CELL && i * 24 + h < endH) cells.push({ d, h, x: i * 24 + h, n, ok: agg.ok[k], l10: agg.l10[k], v: m.value(n, agg.ok[k], agg.l10[k], agg.sum[k]) });
      }
    });
    svg.append("g").selectAll("rect").data(cells).join("rect").attr("class", "cell")
      .attr("x", c => x(c.x) + 0.5).attr("width", Math.max(1, cw - 1)).attr("y", sRow.y + ROW_PAD).attr("height", STRIP_H).attr("rx", 1.5)
      .attr("fill", c => colors[m.cls(c.v)])
      .on("pointermove", (ev, c) => showTip(ev.clientX, ev.clientY, {
        title: `${fmtDay(c.d)} · ${hourLabel(c.h)}–${hourLabel((c.h + 1) % 24)}`,
        value: `${m.fmt(c.v)} ${m.short}`,
        rows: [["On time", `${Math.round((100 * c.ok) / c.n)}%`], ["More than 10 min late", `${Math.round((100 * c.l10) / c.n)}%`], ["Arrivals", c.n.toLocaleString()]],
      }))
      .on("pointerleave", hideTip);

    // Cancellations
    const cRow = rows[1];
    svg.append("g").selectAll("circle").data(cx).join("circle").attr("class", "cancel")
      .attr("cx", a => x(a.h)).attr("cy", a => cRow.y + ROW_PAD + a.lane * DOT_LANE + DOT_LANE / 2).attr("r", 4)
      .attr("opacity", a => (passTime(a.when, state) ? 1 : 0.2));
    svg.append("g").selectAll("circle").data(cx).join("circle").attr("class", "hit")
      .attr("cx", a => x(a.h)).attr("cy", a => cRow.y + ROW_PAD + a.lane * DOT_LANE + DOT_LANE / 2).attr("r", 9)
      .on("pointermove", (ev, a) => { handlers.onRouteHover(a.routes[0]); showTip(ev.clientX, ev.clientY, cancelTip(a)); })
      .on("pointerleave", () => { handlers.onRouteHover(null); hideTip(); })
      .on("click", (ev, a) => handlers.onPickRoute(a.routes[0]));

    // Alert spans
    for (const [row, items] of [[rows[2], dl], [rows[3], dt]]) {
      const g = svg.append("g");
      g.selectAll("rect.span").data(items).join("rect").attr("class", "span")
        .attr("x", a => x(a.h0)).attr("width", a => Math.max(3, x(a.h1) - x(a.h0)))
        .attr("y", a => row.y + ROW_PAD + a.lane * SPAN_LANE + 1).attr("height", SPAN_LANE - 3).attr("rx", 2);
      g.selectAll("rect.hit").data(items).join("rect").attr("class", "hit")
        .attr("x", a => x(a.h0) - 3).attr("width", a => Math.max(9, x(a.h1) - x(a.h0) + 6))
        .attr("y", a => row.y + ROW_PAD + a.lane * SPAN_LANE - 1).attr("height", SPAN_LANE + 1)
        .on("pointermove", (ev, a) => { if (a.routes.length === 1) handlers.onRouteHover(a.routes[0]); showTip(ev.clientX, ev.clientY, spanTip(a)); })
        .on("pointerleave", () => { handlers.onRouteHover(null); hideTip(); })
        .on("click", (ev, a) => { if (a.routes.length === 1) handlers.onPickRoute(a.routes[0]); });
    }

    // Dim days / hours outside the filters (drawn on top, ignores the pointer).
    const dim = svg.append("g").attr("class", "dim");
    days.forEach((d, i) => {
      const xa = x(i * 24), xb = x((i + 1) * 24);
      if (state.daytype != null && isWeekend(d) !== (state.daytype === 1)) {
        dim.append("rect").attr("x", xa).attr("width", xb - xa).attr("y", AXIS_H).attr("height", H - AXIS_H);
      } else if (state.hours) {
        const [h0, h1] = state.hours;
        if (h0 > 0) dim.append("rect").attr("x", xa).attr("width", x(i * 24 + h0) - xa).attr("y", AXIS_H).attr("height", H - AXIS_H);
        if (h1 < 23) dim.append("rect").attr("x", x(i * 24 + h1 + 1)).attr("width", xb - x(i * 24 + h1 + 1)).attr("y", AXIS_H).attr("height", H - AXIS_H);
      }
    });
    // Not collected yet
    if (endH < nDays * 24) dim.append("rect").attr("class", "future").attr("x", x(endH)).attr("width", x(nDays * 24) - x(endH)).attr("y", AXIS_H).attr("height", H - AXIS_H);
  }

  const routeNames = rs => rs.map(i => store.routes[i].short);
  function cancelTip(a) {
    return {
      title: `${fmtDay(a.when)} · ${fmtTime(a.when)} ${a.kind}`,
      value: `Route ${routeNames(a.routes).join(", ")} cancelled`,
      rows: [["Trip", `${a.origin || "?"}${a.dest ? ` → ${a.dest}` : ""}`], ["Reason", a.cause || "not given"],
             ["Announced", `${fmtDay(a.posted)} ${fmtTime(a.posted)}`]],
    };
  }
  function spanTip(a) {
    const names = routeNames(a.routes);
    const text = a.text.length > 160 ? `${a.text.slice(0, 157)}…` : a.text;
    return {
      title: `${a.cat === "delay" ? "Delay alert" : "Detour"} · ${fmtDay(a.start)} ${fmtTime(a.start)} to ${fmtDay(a.end)} ${fmtTime(a.end)}`,
      value: names.length > 8 ? `${names.length} routes` : `Route${names.length > 1 ? "s" : ""} ${names.join(", ")}`,
      rows: [[text, ""]],
    };
  }

  function drawRank(state) {
    const counts = new Map();
    for (const a of cancels) if (passTime(a.when, state)) for (const r of a.routes) counts.set(r, (counts.get(r) || 0) + 1);
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 10);
    rank.replaceChildren();
    const h = document.createElement("h3"); h.textContent = "Most cancelled trips"; rank.append(h);
    if (!top.length) { const p = document.createElement("p"); p.className = "muted"; p.textContent = "No cancellations announced for these days and hours."; rank.append(p); return; }
    const max = top[0][1];
    for (const [r, c] of top) {
      const b = document.createElement("button");
      b.type = "button"; b.className = `rankrow${r === state.route ? " sel" : ""}`;
      b.setAttribute("aria-label", `Route ${store.routeLabel[r]}: ${c} cancelled trips. Select route.`);
      const lab = document.createElement("span"); lab.className = "rk-label"; lab.textContent = store.routes[r].short;
      const track = document.createElement("span"); track.className = "rk-track";
      const bar = document.createElement("i"); bar.style.width = `${(100 * c) / max}%`; track.append(bar);
      const val = document.createElement("span"); val.className = "rk-val"; val.textContent = c;
      b.append(lab, track, val);
      const trips = store.routes[r].trips;
      b.addEventListener("pointermove", ev => { handlers.onRouteHover(r); showTip(ev.clientX, ev.clientY, {
        title: `Route ${store.routeLabel[r]}`, value: `${c} cancelled trip${c > 1 ? "s" : ""} announced`,
        rows: [["Trips observed running (whole period)", trips.toLocaleString()],
               ["Cancelled per 1,000 trips", ((1000 * c) / (trips + c)).toFixed(1)]] }); });
      b.addEventListener("pointerleave", () => { handlers.onRouteHover(null); hideTip(); });
      b.addEventListener("click", () => handlers.onPickRoute(r));
      rank.append(b);
    }
  }

  function drawList(state) {
    const rows = cancels.filter(a => onRoute(a, state.route) && passTime(a.when, state)).sort((a, b) => a.h - b.h);
    list.replaceChildren();
    const h = document.createElement("h3");
    h.textContent = state.route == null ? "Cancelled trips" : `Cancelled trips on route ${store.routes[state.route].short}`;
    list.append(h);
    if (!rows.length) { const p = document.createElement("p"); p.className = "muted"; p.textContent = "None announced for this selection."; list.append(p); return; }
    const wrap = document.createElement("div"); wrap.className = "cx-scroll";
    const t = document.createElement("table");
    const hr = t.createTHead().insertRow();
    for (const c of ["When", "Route", "Trip", "Reason"]) { const th = document.createElement("th"); th.textContent = c; hr.append(th); }
    const tb = t.createTBody();
    for (const a of rows) {
      const tr = tb.insertRow(); tr.tabIndex = 0;
      if (a.routes.includes(state.route)) tr.className = "sel";
      [`${fmtDay(a.when)}, ${fmtTime(a.when)}`, routeNames(a.routes).join(", "),
       `${a.origin || "?"}${a.dest ? ` → ${a.dest}` : ""}`, a.cause || "not given"]
        .forEach(v => { const td = tr.insertCell(); td.textContent = v; });
      tr.addEventListener("click", () => handlers.onPickRoute(a.routes[0]));
      tr.addEventListener("keydown", e => { if (e.key === "Enter") handlers.onPickRoute(a.routes[0]); });
      tr.addEventListener("pointerenter", () => handlers.onRouteHover(a.routes[0]));
      tr.addEventListener("pointerleave", () => handlers.onRouteHover(null));
    }
    wrap.append(t); list.append(wrap);
  }

  function drawSummary(state) {
    const sel = cancels.filter(a => onRoute(a, state.route) && passTime(a.when, state));
    const causes = d3.rollups(sel, v => v.length, a => a.cause || "not given").sort((a, b) => b[1] - a[1]);
    const scope = state.route == null ? "across all routes" : `on route ${store.routes[state.route].short}`;
    summary.textContent = sel.length
      ? `${sel.length} cancelled trip${sel.length > 1 ? "s" : ""} announced ${scope} for this selection. ` +
        `Most common reason: ${causes[0][0]} (${causes[0][1]}).`
      : `No cancelled trips announced ${scope} for this selection.`;
  }

  const api = {
    update(state) { last = state; lastW = timeline.clientWidth; drawTimeline(state); drawRank(state); drawList(state); drawSummary(state); },
  };
  new ResizeObserver(() => {
    const w = timeline.clientWidth;
    if (last && Math.abs(w - lastW) > 2) { lastW = w; drawTimeline(last); }
  }).observe(timeline);
  return api;
}
