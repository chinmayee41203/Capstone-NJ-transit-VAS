// Map view: route lines + stops colored by the current metric. MapLibre GL with a Carto basemap
// (falls back to a plain background if the basemap can't load).
import { METRICS } from "./data.js";
import { showTip, hideTip } from "./tooltip.js";

const MIN_N = 30;                                     // fewer arrivals than this -> "too few" gray
const MIN_N_ROUTE = 15;                               // ...when one route is selected (fewer arrivals per stop)
const minN = state => (state.route != null ? MIN_N_ROUTE : MIN_N);
const NORTH_NJ = [[-74.62, 40.42], [-73.9, 41.08]];

const css = name => getComputedStyle(document.querySelector(".viz-root")).getPropertyValue(name).trim();
const dark = () => matchMedia("(prefers-color-scheme: dark)").matches && document.documentElement.dataset.theme !== "light"
  || document.documentElement.dataset.theme === "dark";

async function basemapStyle() {
  const url = dark()
    ? "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json"
    : "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 6000);
    const r = await fetch(url, { signal: ctl.signal });
    clearTimeout(t);
    if (r.ok) return r.json();
  } catch (_) { /* fall through */ }
  return { version: 8, sources: {}, layers: [{ id: "bg", type: "background", paint: { "background-color": css("--page") } }] };
}

export async function createMap(container, store, handlers) {
  const map = new maplibregl.Map({
    container, style: await basemapStyle(), bounds: NORTH_NJ, attributionControl: { compact: true },
    dragRotate: false, pitchWithRotate: false,
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

  let ready = false, pending = null, ctx = null;
  const stopFeature = i => ({ type: "Feature", id: i, geometry: { type: "Point", coordinates: [store.stops.lon[i], store.stops.lat[i]] }, properties: { i, c: -1, g: 1 } });

  map.on("load", () => {
    const seq = [0, 1, 2, 3, 4].map(k => css(`--seq-${k}`));
    map.addSource("routes", { type: "geojson", data: store.lines });
    map.addSource("stops", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    const w = (a, b) => ["interpolate", ["linear"], ["zoom"], 8, a, 13, b];
    map.addLayer({ id: "routes-base", type: "line", source: "routes",
      paint: { "line-color": css("--route-base"), "line-width": w(0.6, 1.6), "line-opacity": 0.55 },
      layout: { "line-join": "round", "line-cap": "round" } });
    map.addLayer({ id: "route-hover", type: "line", source: "routes", filter: ["==", ["get", "r"], -1],
      paint: { "line-color": css("--route-sel"), "line-width": w(1.6, 3.5), "line-opacity": 0.45 },
      layout: { "line-join": "round", "line-cap": "round" } });
    map.addLayer({ id: "route-sel", type: "line", source: "routes", filter: ["==", ["get", "r"], -1],
      paint: { "line-color": css("--text-secondary"), "line-width": w(1.5, 3.5), "line-opacity": 0.6 },
      layout: { "line-join": "round", "line-cap": "round" } });
    map.addLayer({ id: "route-hit", type: "line", source: "routes",
      paint: { "line-color": "#000", "line-width": 12, "line-opacity": 0 } });
    map.addLayer({ id: "stops", type: "circle", source: "stops",
      layout: { "circle-sort-key": ["get", "c"] },
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 7, 1.6, 10, 2.6, 13, 5, 16, 8],
        "circle-color": ["match", ["get", "c"], 0, seq[0], 1, seq[1], 2, seq[2], 3, seq[3], 4, seq[4], css("--nodata")],
        "circle-opacity": ["*", ["case", ["==", ["get", "c"], -1], 0.55, 1], ["case", ["==", ["get", "g"], 1], 1, 0.18]],
        "circle-stroke-color": css("--surface-1"),
        "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 9, 0, 12, 0.8, 15, 1.5],
      } });
    map.addLayer({ id: "stop-sel", type: "circle", source: "stops", filter: ["==", ["get", "i"], -1],
      paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 7, 6, 13, 10, 16, 13], "circle-color": "rgba(0,0,0,0)",
               "circle-stroke-color": css("--route-sel"), "circle-stroke-width": 2.5 } });
    map.addLayer({ id: "stop-hover", type: "circle", source: "stops", filter: ["==", ["get", "i"], -1],
      paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 7, 6, 13, 10, 16, 13], "circle-color": "rgba(0,0,0,0)",
               "circle-stroke-color": css("--text-secondary"), "circle-stroke-width": 1.5 } });
    ready = true;
    if (pending) { api.update(...pending); pending = null; }
  });

  // Pointer: stops win over route lines; hit boxes are larger than the marks.
  const hitStop = p => {
    const f = map.queryRenderedFeatures([[p.x - 7, p.y - 7], [p.x + 7, p.y + 7]], { layers: ["stops"] });
    if (!f.length) return null;
    let best = f[0], bd = Infinity;
    for (const g of f) {
      const q = map.project(g.geometry.coordinates); const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
      if (d < bd) { bd = d; best = g; }
    }
    return best.properties.i;
  };
  const hitRoute = p => {
    const f = map.queryRenderedFeatures([[p.x - 4, p.y - 4], [p.x + 4, p.y + 4]], { layers: ["route-hit"] });
    if (!f.length) return null;
    if (ctx?.state.route != null && f.some(g => g.properties.r === ctx.state.route)) return ctx.state.route;
    return f[0].properties.r;
  };

  map.on("mousemove", e => {
    if (!ready || !ctx) return;
    const s = hitStop(e.point);
    const r = s == null ? hitRoute(e.point) : null;
    map.getCanvas().style.cursor = s != null || r != null ? "pointer" : "";
    if (s != null) {
      const { agg } = ctx, m = METRICS[ctx.state.metric], n = agg.n[s];
      const routes = [...store.routesAtStop[s]].map(r => store.routes[r].short);
      showTip(e.originalEvent.clientX, e.originalEvent.clientY, {
        title: store.stopLabel[s],
        value: n >= minN(ctx.state) ? `${m.fmt(m.value(n, agg.ok[s], agg.l10[s], agg.sum[s]))} ${m.short}` : "Too few arrivals to rate",
        rows: [
          ["Arrivals in selection", n.toLocaleString()],
          ...(n ? [["On time", `${Math.round((100 * agg.ok[s]) / n)}%`], ["More than 10 min late", `${Math.round((100 * agg.l10[s]) / n)}%`]] : []),
          ["Routes", routes.length > 8 ? `${routes.slice(0, 8).join(", ")} +${routes.length - 8}` : routes.join(", ")],
        ],
      });
      handlers.onRouteHover(null);
      handlers.onStopHover(s);
    } else if (r != null) {
      const t = ctx.routeTotals, m = METRICS[ctx.state.metric], n = t.n[r];
      showTip(e.originalEvent.clientX, e.originalEvent.clientY, {
        title: `Route ${store.routeLabel[r]}`,
        value: n >= MIN_N ? `${m.fmt(m.value(n, t.ok[r], t.l10[r], t.sum[r]))} ${m.short}` : "Too few arrivals in selection",
        rows: [["Arrivals in selection", n.toLocaleString()], ["Click to select this route", ""]],
      });
      handlers.onRouteHover(r);
      handlers.onStopHover(null);
    } else {
      hideTip();
      handlers.onRouteHover(null);
      handlers.onStopHover(null);
    }
  });
  map.on("mouseout", () => { hideTip(); handlers.onRouteHover(null); handlers.onStopHover(null); });
  map.on("click", e => {
    if (!ready) return;
    const s = hitStop(e.point);
    if (s != null) return handlers.onStop(s);
    const r = hitRoute(e.point);
    if (r != null) handlers.onRoute(r);
  });

  let lastRoute = null;
  const api = {
    // agg = store.byStop(...) for the current filter; routeTotals = store.byRoute(...)
    update(state, agg, routeTotals) {
      if (!ready) { pending = [state, agg, routeTotals]; return; }
      ctx = { state, agg, routeTotals };
      const m = METRICS[state.metric];
      const seg = state.segment ? state.segment.stops : null;
      const feats = [];
      for (let s = 0; s < store.nStops; s++) {
        const n = agg.n[s];
        if (!n) continue;
        const f = stopFeature(s);
        f.properties.c = n >= minN(state) ? m.cls(m.value(n, agg.ok[s], agg.l10[s], agg.sum[s])) : -1;
        f.properties.g = !seg || seg.has(s) ? 1 : 0;
        feats.push(f);
      }
      map.getSource("stops").setData({ type: "FeatureCollection", features: feats });
      map.setFilter("route-sel", ["==", ["get", "r"], state.route ?? -1]);
      map.setFilter("stop-sel", ["==", ["get", "i"], state.stop ?? -1]);
      map.setPaintProperty("routes-base", "line-opacity", state.route == null ? 0.55 : 0.2);
      // One route selected: fewer, more important stops -> draw them bigger.
      map.setPaintProperty("stops", "circle-radius", state.route == null
        ? ["interpolate", ["linear"], ["zoom"], 7, 1.6, 10, 2.6, 13, 5, 16, 8]
        : ["interpolate", ["linear"], ["zoom"], 7, 3, 10, 4.5, 13, 7, 16, 10]);
      if (state.route != null && state.route !== lastRoute && store.routeBBox[state.route]) {
        const b = store.routeBBox[state.route];
        map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 40, duration: 600, maxZoom: 14 });
      }
      if (state.stop != null && state.route == null) {
        const p = [store.stops.lon[state.stop], store.stops.lat[state.stop]];
        if (!map.getBounds().contains(p)) map.easeTo({ center: p, duration: 500 });
      }
      lastRoute = state.route;
    },
    hoverStop(s) {
      if (ready) map.setFilter("stop-hover", ["==", ["get", "i"], s ?? -1]);
    },
    hoverRoute(r) {
      if (ready) map.setFilter("route-hover", ["==", ["get", "r"], r ?? -1]);
    },
    resize() { map.resize(); },
  };
  return api;
}

export { MIN_N, MIN_N_ROUTE };
