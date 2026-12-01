// "How late": share of arrivals per delay band for the selection, with the all-routes
// distribution (same days and hours) as a comparison tick when something narrower is selected.
import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7.9.0/+esm";
import { showTip, hideTip } from "./tooltip.js";

const H = 300, M = { top: 34, right: 10, bottom: 46, left: 40 };
const SHORT = ["< −5", "−5 to −1", "±1", "1–3", "3–5", "5–10", "10–15", "15–20", "20–30", "30–45", "> 45"];
const LONG = ["More than 5 min early", "1 to 5 min early", "Within 1 min", "1 to 3 min late", "3 to 5 min late",
              "5 to 10 min late", "10 to 15 min late", "15 to 20 min late", "20 to 30 min late", "30 to 45 min late",
              "More than 45 min late"];
const ON_TIME = [2, 3, 4], LATE10 = [6, 7, 8, 9, 10];

export function createDist(container, legendEl, numbersEl, handlers) {
  const root = d3.select(container);
  let last = null, lastW = 0;

  function draw(d) {
    root.selectAll("*").remove();
    const width = container.clientWidth;
    if (width < 120) return;
    const { sel, cmp, cmpLabel } = d;
    const nSel = d3.sum(sel), nCmp = cmp ? d3.sum(cmp) : 0;
    renderLegend(!!cmp, cmpLabel);
    renderNumbers(sel, nSel, cmp, nCmp, cmpLabel);
    if (nSel < 30) {
      root.append("div").attr("class", "empty").text("Too few arrivals in this selection to show a distribution.");
      return;
    }
    const pSel = Array.from(sel, v => (100 * v) / nSel);
    const pCmp = cmp ? Array.from(cmp, v => (100 * v) / nCmp) : null;

    const iw = width - M.left - M.right;
    const rot = (iw / 11) * 0.82 < 34;                     // narrow: rotate the band labels
    const bottom = rot ? 64 : M.bottom, h = H + (rot ? 18 : 0), ih = h - M.top - bottom;
    const svg = root.append("svg").attr("width", width).attr("height", h)
      .attr("role", "img").attr("aria-label", "Share of arrivals by delay band");
    const g = svg.append("g").attr("transform", `translate(${M.left},${M.top})`);
    const x = d3.scaleBand().domain(d3.range(11)).range([0, iw]).paddingInner(0.18).paddingOuter(0.05);
    const y = d3.scaleLinear().domain([0, Math.max(5, d3.max([...pSel, ...(pCmp || [])]))]).range([ih, 0]).nice();

    // On-time background band
    const x0 = x(ON_TIME[0]) - (x.step() - x.bandwidth()) / 2, x1 = x(ON_TIME.at(-1)) + x.bandwidth() + (x.step() - x.bandwidth()) / 2;
    g.append("rect").attr("class", "ontime-bg").attr("x", x0).attr("width", x1 - x0).attr("y", 0).attr("height", ih).attr("rx", 4);

    g.append("g").attr("class", "grid").call(d3.axisLeft(y).ticks(4).tickSize(-iw).tickFormat(""));
    g.append("g").attr("class", "axis").call(d3.axisLeft(y).ticks(4).tickSizeOuter(0).tickFormat(v => `${v}%`));
    const xa = g.append("g").attr("class", "axis").attr("transform", `translate(0,${ih})`)
      .call(d3.axisBottom(x).tickFormat(k => SHORT[k]).tickSizeOuter(0));
    if (rot) xa.selectAll(".tick text").attr("transform", "rotate(-35)").attr("text-anchor", "end").attr("dx", "-0.3em").attr("dy", "0.5em");
    g.append("text").attr("x", iw).attr("y", ih + bottom - 6).attr("text-anchor", "end").text("Minutes late (negative = early)");

    // Bars: rounded top, square at the baseline.
    const bw = x.bandwidth(), r = Math.min(4, bw / 2);
    const barPath = (bx, by, h) => h <= 0 ? "" : h < r
      ? `M${bx},${by + h}V${by}H${bx + bw}V${by + h}Z`
      : `M${bx},${by + h}V${by + r}Q${bx},${by} ${bx + r},${by}H${bx + bw - r}Q${bx + bw},${by} ${bx + bw},${by + r}V${by + h}Z`;
    const bars = g.append("g").selectAll("g").data(d3.range(11)).join("g").attr("class", "b");
    bars.append("path").attr("class", "bar").attr("d", k => barPath(x(k), y(pSel[k]), ih - y(pSel[k])));
    if (pCmp) bars.append("line").attr("class", "cmp")
      .attr("x1", k => x(k) - 2).attr("x2", k => x(k) + bw + 2).attr("y1", k => y(pCmp[k])).attr("y2", k => y(pCmp[k]));
    bars.append("rect").attr("class", "bar-hit").attr("x", k => x(k) - (x.step() - bw) / 2).attr("width", x.step())
      .attr("y", 0).attr("height", ih)
      .on("pointermove", (ev, k) => showTip(ev.clientX, ev.clientY, {
        title: LONG[k],
        value: `${pSel[k].toFixed(1)}% of arrivals`,
        rows: [["Arrivals", Math.round(sel[k]).toLocaleString()], ...(pCmp ? [[cmpLabel, `${pCmp[k].toFixed(1)}%`]] : [])],
      }))
      .on("pointerleave", hideTip);

    // Two selective annotations: total on time, total more than 10 min late.
    const annot = (ks, label, yy) => {
      const a = g.append("g").attr("class", "annot");
      const ax0 = x(ks[0]), ax1 = x(ks.at(-1)) + bw;
      const tot = d3.sum(ks, k => pSel[k]);
      a.append("line").attr("x1", ax0).attr("x2", ax1).attr("y1", yy).attr("y2", yy);
      a.append("line").attr("x1", ax0).attr("x2", ax0).attr("y1", yy).attr("y2", yy + 4);
      a.append("line").attr("x1", ax1).attr("x2", ax1).attr("y1", yy).attr("y2", yy + 4);
      const t = a.append("text").attr("x", (ax0 + ax1) / 2).attr("y", yy - 5).attr("text-anchor", "middle");
      t.append("tspan").attr("class", "val").text(`${Math.round(tot)}%`);
      t.append("tspan").text(` ${label}`);
    };
    annot(ON_TIME, "on time", -14);
    annot(LATE10, "more than 10 min late", -14);
  }

  function renderLegend(hasCmp, cmpLabel) {
    legendEl.replaceChildren();
    const key = (cls, text) => {
      const s = document.createElement("span"); s.className = "key";
      const i = document.createElement("i"); i.className = cls;
      const t = document.createElement("span"); t.textContent = text;
      s.append(i, t); legendEl.append(s);
    };
    key("rect", "This selection");
    if (hasCmp) key("line", cmpLabel);
  }

  function renderNumbers(sel, nSel, cmp, nCmp, cmpLabel) {
    const summary = numbersEl.querySelector("summary");
    numbersEl.replaceChildren(summary);
    const t = document.createElement("table");
    const hr = t.createTHead().insertRow();
    for (const [h, c] of [["Delay band", ""], ["Arrivals", "num"], ["Share", "num"], ...(cmp ? [[cmpLabel, "num"]] : [])]) {
      const th = document.createElement("th"); th.textContent = h; if (c) th.className = c; hr.append(th);
    }
    const tb = t.createTBody();
    for (let k = 0; k < 11; k++) {
      const tr = tb.insertRow();
      const cells = [LONG[k], Math.round(sel[k]).toLocaleString(), nSel ? `${((100 * sel[k]) / nSel).toFixed(1)}%` : "–"];
      if (cmp) cells.push(nCmp ? `${((100 * cmp[k]) / nCmp).toFixed(1)}%` : "–");
      cells.forEach((v, i) => { const td = tr.insertCell(); td.textContent = v; if (i) td.className = "num"; });
    }
    numbersEl.append(t);
  }

  new ResizeObserver(() => {
    const w = container.clientWidth;
    if (last && Math.abs(w - lastW) > 2) { lastW = w; draw(last); }
  }).observe(container);
  return { update(d) { last = d; draw(d); } };
}
