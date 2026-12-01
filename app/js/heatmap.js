// Route x hour heatmap. Brush the hour axis to set the time window for every view.
import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm";
import { METRICS } from "./data.js";
import { showTip, hideTip } from "./tooltip.js";

export const MIN_CELL = 30;
const ROW_H = 14, GAP = 2, LABEL_W = 44, AXIS_H = 38, RIGHT = 6;

export const hourLabel = h => `${h % 12 || 12} ${h < 12 || h === 24 ? "AM" : "PM"}`;
export const hoursLabel = ([a, b]) => `${hourLabel(a)}–${hourLabel((b + 1) % 24)}`;

export function createHeatmap(container, store, handlers) {
  const axisDiv = d3.select(container).append("div").attr("class", "heat-axis");
  const body = d3.select(container).append("div").attr("class", "heat-body");
  const axisSvg = axisDiv.append("svg");
  const bodySvg = body.append("svg");
  let width = container.clientWidth, cw = 0, last = null, lastSel = null, hovered = null;
  const seq = () => [0, 1, 2, 3, 4].map(k => getComputedStyle(container).getPropertyValue(`--seq-${k}`).trim());

  const brush = d3.brushX().on("end", ev => {
    if (!ev.sourceEvent) return;                          // programmatic move
    if (!ev.selection) return handlers.onHours(null);
    let [x0, x1] = ev.selection.map(x => (x - LABEL_W) / cw);
    let h0 = Math.max(0, Math.min(23, Math.floor(x0 + 0.25)));
    let h1 = Math.max(h0, Math.min(23, Math.ceil(x1 - 0.25) - 1));
    if (h0 === 0 && h1 === 23) return handlers.onHours(null);
    handlers.onHours([h0, h1]);
  });

  function drawAxis(hours) {
    axisSvg.attr("width", width).attr("height", AXIS_H);
    axisSvg.selectAll("*").remove();
    const x = d3.scaleLinear().domain([0, 24]).range([LABEL_W, LABEL_W + 24 * cw]);
    const g = axisSvg.append("g").attr("transform", `translate(0,${AXIS_H - 8})`);
    g.call(d3.axisTop(x).tickValues(d3.range(0, 25, 3)).tickFormat(h => (h === 24 ? "" : hourLabel(h))).tickSize(5).tickSizeOuter(0));
    g.selectAll(".tick text").attr("text-anchor", "start").attr("dx", 2);
    axisSvg.append("text").attr("x", 0).attr("y", AXIS_H - 14).text("Route");
    const bg = axisSvg.append("g").attr("class", "brush");
    brush.extent([[LABEL_W, 4], [LABEL_W + 24 * cw, AXIS_H - 2]]);
    bg.call(brush);
    bg.call(brush.move, hours ? [x(hours[0]), x(hours[1] + 1)] : null);
    bg.select(".overlay").append("title").text("Drag to choose hours");
  }

  function draw(d) {
    const { state, rows, cells, totals } = d;
    const m = METRICS[state.metric];
    const colors = seq();
    width = container.clientWidth;
    if (width < 120) return;                              // hidden (table view); the ResizeObserver redraws on show
    cw = (width - LABEL_W - RIGHT) / 24;
    drawAxis(state.hours);

    bodySvg.selectAll("*").remove();
    body.selectAll(".heat-empty").remove();
    if (!rows.length) {
      body.append("div").attr("class", "heat-empty").text("No route has enough arrivals for this selection.");
      bodySvg.attr("height", 0);
      return;
    }
    bodySvg.attr("width", width).attr("height", rows.length * ROW_H + 4);
    const inHours = h => !state.hours || (h >= state.hours[0] && h <= state.hours[1]);

    const row = bodySvg.selectAll("g.row").data(rows).join("g")
      .attr("class", r => `row${r === state.route ? " sel" : ""}`)
      .attr("transform", (r, i) => `translate(0,${i * ROW_H + 2})`)
      .on("pointerenter", (ev, r) => handlers.onRouteHover(r))
      .on("pointerleave", () => handlers.onRouteHover(null));
    row.append("rect").attr("class", "rowbg").attr("x", 0).attr("y", -1).attr("width", width).attr("height", ROW_H).attr("fill", "transparent");
    const lab = row.append("g").attr("class", "rowlabel").attr("tabindex", 0).attr("role", "button")
      .attr("aria-label", r => `Select route ${store.routeLabel[r]}`)
      .on("click", (ev, r) => handlers.onRoute(r))
      .on("keydown", (ev, r) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); handlers.onRoute(r); } });
    lab.append("rect").attr("width", LABEL_W - 4).attr("height", ROW_H - GAP).attr("fill", "transparent");
    lab.append("text").attr("x", LABEL_W - 8).attr("y", ROW_H / 2).attr("dy", "0.32em").attr("text-anchor", "end")
      .text(r => store.routes[r].short);

    row.each(function (r) {
      const g = d3.select(this);
      for (let h = 0; h < 24; h++) {
        const k = r * 24 + h, n = cells.n[k];
        if (n < MIN_CELL) continue;
        const v = m.value(n, cells.ok[k], cells.l10[k], cells.sum[k]);
        g.append("rect").attr("class", "cell")
          .attr("x", LABEL_W + h * cw + GAP / 2).attr("y", 0)
          .attr("width", Math.max(1, cw - GAP)).attr("height", ROW_H - GAP).attr("rx", 2)
          .attr("fill", colors[m.cls(v)]).attr("opacity", inHours(h) ? 1 : 0.28)
          .datum({ r, h, n, v, ok: cells.ok[k], l10: cells.l10[k] });
      }
    });
    bodySvg.selectAll("rect.cell")
      .on("pointermove", (ev, c) => showTip(ev.clientX, ev.clientY, {
        title: `Route ${store.routeLabel[c.r]} · ${hoursLabel([c.h, c.h])}`,
        value: `${m.fmt(c.v)} ${m.short}`,
        rows: [["Arrivals", c.n.toLocaleString()], ["On time", `${Math.round((100 * c.ok) / c.n)}%`],
               ["More than 10 min late", `${Math.round((100 * c.l10) / c.n)}%`]],
      }))
      .on("pointerleave", hideTip)
      .on("click", (ev, c) => handlers.onRoute(c.r));

    if (state.route !== lastSel && state.route != null) {
      const i = rows.indexOf(state.route);
      if (i >= 0) {
        const top = i * ROW_H, el = body.node();
        if (top < el.scrollTop || top > el.scrollTop + el.clientHeight - ROW_H) el.scrollTo({ top: Math.max(0, top - el.clientHeight / 3), behavior: "smooth" });
      }
    }
    lastSel = state.route;
    if (hovered != null) api.hoverRoute(hovered);
  }

  const api = {
    update(d) { last = d; draw(d); },
    hoverRoute(r) {
      hovered = r;
      bodySvg.selectAll("g.row").classed("hover", x => x === r);
    },
  };
  new ResizeObserver(() => { if (last && Math.abs(container.clientWidth - width) > 2) draw(last); }).observe(container);
  return api;
}
