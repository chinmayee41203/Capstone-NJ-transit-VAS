// "Along the route": delay at each stop in order, for the selected route + direction.
// With no route selected it shows all routes together, by miles from the first stop.
// Brushing the route (by distance) selects a stretch of stops for every other view.
import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm";
import { METRICS } from "./data.js";
import { showTip, hideTip } from "./tooltip.js";

const H = 300, M = { top: 18, right: 14, bottom: 46, left: 46 };
const fmtMin = v => `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(1)} min`;

export function createProfile(container, store, handlers) {
  const root = d3.select(container);
  let last = null, hovered = null, svg = null, x = null, y = null, pts = [];
  const seq = () => [0, 1, 2, 3, 4].map(k => getComputedStyle(container).getPropertyValue(`--seq-${k}`).trim());

  function draw(d) {
    root.selectAll("*").remove();
    const width = container.clientWidth;
    if (width < 120) return;
    const { state, mode, points, ends, dir } = d;
    pts = points;
    const m = METRICS[state.metric], colors = seq();
    if (!points.length) {
      root.append("div").attr("class", "empty").text(mode === "route"
        ? "Not enough arrivals on this route for the selected days and hours."
        : "Not enough arrivals for the selected days and hours.");
      return;
    }
    const iw = width - M.left - M.right, ih = H - M.top - M.bottom;
    svg = root.append("svg").attr("width", width).attr("height", H)
      .attr("role", "img").attr("aria-label", mode === "route" ? "Delay at each stop along the route" : "Delay by miles from the first stop");
    const g = svg.append("g").attr("transform", `translate(${M.left},${M.top})`);

    const xmax = d3.max(points, p => p.x) || 1;
    x = d3.scaleLinear().domain([0, xmax]).range([0, iw]).nice();
    const ymin = Math.min(-2, d3.min(points, p => p.med));
    const ymax = Math.min(60, Math.max(8, d3.max(points, p => p.p90)));
    y = d3.scaleLinear().domain([ymin, ymax]).range([ih, 0]).nice();

    g.append("g").attr("class", "grid").call(d3.axisLeft(y).ticks(5).tickSize(-iw).tickFormat(""));
    const band = g.append("g").attr("class", "band");
    band.append("rect").attr("x", 0).attr("width", iw).attr("y", y(5)).attr("height", Math.max(0, y(-1) - y(5)));
    band.append("text").attr("x", 6).attr("y", y(5) + 12).text("On time (−1 to +5 min)");
    g.append("line").attr("class", "zero").attr("x1", 0).attr("x2", iw).attr("y1", y(0)).attr("y2", y(0));

    g.append("g").attr("class", "axis").attr("transform", `translate(0,${ih})`)
      .call(d3.axisBottom(x).ticks(Math.max(3, Math.floor(iw / 70))).tickSizeOuter(0));
    g.append("g").attr("class", "axis").call(d3.axisLeft(y).ticks(5).tickSizeOuter(0).tickFormat(v => (v > 0 ? `+${v}` : v)));
    g.append("text").attr("x", -M.left + 2).attr("y", -6).text("Minutes late");
    g.append("text").attr("x", iw).attr("y", ih + 34).attr("text-anchor", "end")
      .text(mode === "route" ? "Miles from the first stop" : "Miles from the first stop of each trip");

    if (mode === "route" && ends) {
      const e = g.append("g").attr("class", "ends");
      e.append("text").attr("x", 0).attr("y", ih + 34).text(`From ${ends[0]}`);
    }

    const cy = p => y(Math.max(y.domain()[0], Math.min(y.domain()[1], p)));
    g.append("path").attr("class", "p90").datum(points)
      .attr("d", d3.area().x(p => x(p.x)).y0(p => cy(p.med)).y1(p => cy(p.p90)).curve(d3.curveMonotoneX));
    g.append("path").attr("class", "med").datum(points)
      .attr("d", d3.line().x(p => x(p.x)).y(p => cy(p.med)).curve(d3.curveMonotoneX));

    // Brush a stretch (route mode only). Drawn under the dots so dots stay hoverable.
    if (mode === "route") {
      const brush = d3.brushX().extent([[0, 0], [iw, ih]]).on("end", ev => {
        if (!ev.sourceEvent) return;
        if (!ev.selection) return handlers.onSegment(null);
        const [d0, d1] = ev.selection.map(v => Math.round(x.invert(v) * 100) / 100);
        handlers.onSegment({ dir, d0, d1 });              // main builds the stop set (same path as a shared link)
      });
      const bg = g.append("g").attr("class", "brush").call(brush);
      const seg = state.segment && state.segment.dir === dir ? state.segment : null;
      bg.call(brush.move, seg ? [x(seg.d0), x(seg.d1)] : null);
      bg.select(".overlay").append("title").text("Drag to select a stretch of the route");
    }

    const dots = g.append("g").selectAll("g").data(points).join("g")
      .attr("transform", p => `translate(${x(p.x)},${cy(p.med)})`);
    dots.append("circle").attr("class", "dot").attr("r", 4)
      .attr("fill", p => colors[m.cls(m.value(p.n, p.ok, p.l10, p.sum))]);
    dots.append("circle").attr("class", "hit").attr("r", 11)
      .attr("tabindex", mode === "route" ? 0 : null)
      .on("pointermove", (ev, p) => { tip(ev.clientX, ev.clientY, p, mode); if (mode === "route") handlers.onStopHover(p.s); })
      .on("pointerleave", () => { hideTip(); if (mode === "route") handlers.onStopHover(null); })
      .on("focus", function (ev, p) { const b = this.getBoundingClientRect(); tip(b.right, b.top, p, mode); if (mode === "route") handlers.onStopHover(p.s); })
      .on("blur", () => { hideTip(); handlers.onStopHover(null); })
      .on("click", (ev, p) => { if (mode === "route") handlers.onStop(p.s); })
      .on("keydown", (ev, p) => { if (mode === "route" && ev.key === "Enter") handlers.onStop(p.s); });

    if (mode === "route" && state.stop != null) {
      const p = points.find(q => q.s === state.stop);
      if (p) g.append("circle").attr("class", "ring").attr("r", 8).attr("cx", x(p.x)).attr("cy", cy(p.med));
    }
    g.append("circle").attr("class", "hover-ring").attr("r", 8).attr("visibility", "hidden");
    if (hovered != null) api.hoverStop(hovered);
  }

  function tip(cx, cy, p, mode) {
    showTip(cx, cy, {
      title: mode === "route" ? `${p.label} · mile ${p.x.toFixed(1)}`
        : p.x >= 40 ? "40+ miles from the first stop" : `${p.x}–${p.x + 1} miles from the first stop`,
      value: `${fmtMin(p.med)} typical`,
      rows: [["9 in 10 arrive within", fmtMin(p.p90)], ["On time", `${Math.round((100 * p.ok) / p.n)}%`],
             ["More than 10 min late", `${Math.round((100 * p.l10) / p.n)}%`], ["Arrivals", p.n.toLocaleString()]],
    });
  }

  const api = {
    update(d) { last = d; draw(d); },
    hoverStop(s) {
      hovered = s;
      if (!svg || !x) return;
      const ring = svg.select(".hover-ring");
      const p = s == null ? null : pts.find(q => q.s === s);
      if (!p) return ring.attr("visibility", "hidden");
      const cy = y(Math.max(y.domain()[0], Math.min(y.domain()[1], p.med)));
      ring.attr("cx", x(p.x)).attr("cy", cy).attr("visibility", "visible");
    },
  };
  let lastW = 0;
  new ResizeObserver(() => {
    const w = container.clientWidth;
    if (last && Math.abs(w - lastW) > 2) { lastW = w; draw(last); }
  }).observe(container);
  return api;
}
