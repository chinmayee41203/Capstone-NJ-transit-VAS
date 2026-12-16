// Loads web/public/data (built by scripts/build_data.py) and answers every aggregation the views need.
// All delay-bin counts are additive, so any filter = sum of matching cube rows.

const TYPED = { uint8: Uint8Array, uint16: Uint16Array, uint32: Uint32Array, int32: Int32Array };

async function fetchJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
}

async function fetchBinary(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  const bytes = new Uint8Array(await r.arrayBuffer());
  // Some servers decompress .gz transparently (Content-Encoding); only gunzip if the magic bytes are there.
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new Response(stream).arrayBuffer();
  }
  return bytes.buffer;
}

async function loadCube(base, schema) {
  const buf = await fetchBinary(base + schema.file);
  const cols = {};
  for (const c of schema.columns) cols[c.name] = new TYPED[c.dtype](buf, c.offset, c.length);
  return { rows: schema.rows, cols };
}

export async function loadData(base = "data/") {
  const manifest = await fetchJSON(base + "manifest.json");
  const [routes, stops, routeStops, lines, alerts, cubeStop, cubeTime] = await Promise.all([
    fetchJSON(base + "routes.json"), fetchJSON(base + "stops.json"), fetchJSON(base + "route_stops.json"),
    fetchJSON(base + "route_lines.geojson"), fetchJSON(base + "alerts.json"),
    loadCube(base, manifest.cubes.stop), loadCube(base, manifest.cubes.time),
  ]);
  return new Store({ manifest, routes, stops, routeStops, lines, alerts, cubeStop, cubeTime });
}

// ----------------------------------------------------------------------------- bins -> numbers

const NB = 11;
// Minutes. Open-ended outer bins get nominal bounds, used only for interpolated quantiles.
const LO = [-15, -5, -1, 1, 3, 5, 10, 15, 20, 30, 45];
const HI = [-5, -1, 1, 3, 5, 10, 15, 20, 30, 45, 90];

export function quantileFromBins(b, q, off = 0) {
  let n = 0;
  for (let k = 0; k < NB; k++) n += b[off + k];
  if (!n) return NaN;
  const target = q * n;
  let cum = 0;
  for (let k = 0; k < NB; k++) {
    const v = b[off + k];
    if (cum + v >= target && v > 0) return LO[k] + ((target - cum) / v) * (HI[k] - LO[k]);
    cum += v;
  }
  return HI[NB - 1];
}

const SMALL = new Set(["at", "and", "of", "to", "the", "via", "on", "in", "for", "from"]);
const KEEP_UPPER = new Set(["PABT", "PATH", "NJT", "GWB", "NJ", "NY", "NYC", "US", "II", "III", "HBLR", "NJPAC", "PNC", "MLK", "JFK"]);
// "FERRY ST AT CHAMBERS ST" -> "Ferry St at Chambers St"
export function titleCase(str) {
  return String(str).replace(/[A-Za-z][A-Za-z'.]*/g, (w, i, full) => {
    if (i > 0 && /[0-9]/.test(full[i - 1])) return w.toLowerCase();     // 12TH -> 12th
    const u = w.toUpperCase();
    if (KEEP_UPPER.has(u.replace(/\./g, ""))) return u;
    const l = w.toLowerCase();
    if (i > 0 && SMALL.has(l)) return l;
    return l[0].toUpperCase() + l.slice(1);
  });
}

export const METRICS = {
  ontime: {
    label: "On-time %", short: "on time", unit: "%",
    value: (n, ok, l10, sum) => (100 * ok) / n,
    cls: v => (v >= 75 ? 0 : v >= 65 ? 1 : v >= 55 ? 2 : v >= 45 ? 3 : 4),
    legend: ["≥75%", "65–75", "55–65", "45–55", "<45%"],
    fmt: v => `${Math.round(v)}%`,
    better: "higher",
  },
  late10: {
    label: "% more than 10 min late", short: "more than 10 min late", unit: "%",
    value: (n, ok, l10) => (100 * l10) / n,
    cls: v => (v < 5 ? 0 : v < 10 ? 1 : v < 20 ? 2 : v < 30 ? 3 : 4),
    legend: ["<5%", "5–10", "10–20", "20–30", "≥30%"],
    fmt: v => `${Math.round(v)}%`,
    better: "lower",
  },
  delay: {
    label: "Average delay", short: "average delay", unit: "min",
    value: (n, ok, l10, sum) => sum / n / 60,
    cls: v => (v < 1 ? 0 : v < 2 ? 1 : v < 4 ? 2 : v < 7 ? 3 : 4),
    legend: ["<1 min", "1–2", "2–4", "4–7", "≥7 min"],
    fmt: v => `${v.toFixed(1)} min`,
    better: "lower",
  },
};

// ----------------------------------------------------------------------------- store

class Store {
  constructor(d) {
    Object.assign(this, d);
    const defs = d.manifest.definitions;
    const c = d.cubeStop.cols;
    const N = d.cubeStop.rows;
    this.N = N;
    this.nRoutes = d.routes.length;
    this.nStops = d.stops.id.length;

    // Per-row derived counts (computed once).
    const bins = Array.from({ length: NB }, (_, k) => c[`b${k}`]);
    this.bins = bins;
    const n = new Uint32Array(N), ok = new Uint32Array(N), l10 = new Uint32Array(N);
    const okSet = new Set(defs.on_time.bins), l10Set = new Set(defs.late10.bins);
    for (let k = 0; k < NB; k++) {
      const b = bins[k], isOk = okSet.has(k), isL = l10Set.has(k);
      for (let i = 0; i < N; i++) {
        const v = b[i];
        n[i] += v;
        if (isOk) ok[i] += v;
        if (isL) l10[i] += v;
      }
    }
    Object.assign(this, { rowN: n, rowOk: ok, rowL10: l10, rowSum: c.sum_delay_s, R: c.r, D: c.dir, S: c.s, H: c.hour, T: c.daytype });
    this.NB = NB;

    // Row ranges per route (cube is sorted by r), row lists per stop.
    this.routeStart = new Uint32Array(this.nRoutes + 1).fill(N);
    for (let i = N - 1; i >= 0; i--) this.routeStart[c.r[i]] = i;
    for (let r = this.nRoutes - 1; r >= 0; r--) if (this.routeStart[r] === N) this.routeStart[r] = this.routeStart[r + 1];
    const cnt = new Uint32Array(this.nStops + 1);
    for (let i = 0; i < N; i++) cnt[c.s[i] + 1]++;
    for (let s = 0; s < this.nStops; s++) cnt[s + 1] += cnt[s];
    this.stopStart = cnt.slice();
    this.stopRows = new Uint32Array(N);
    const fill = cnt.slice();
    for (let i = 0; i < N; i++) this.stopRows[fill[c.s[i]]++] = i;

    // Routes serving each stop; route bounding boxes.
    this.routesAtStop = Array.from({ length: this.nStops }, () => new Set());
    const rs = d.routeStops;
    for (let i = 0; i < rs.r.length; i++) this.routesAtStop[rs.s[i]].add(rs.r[i]);
    this.routeBBox = new Array(this.nRoutes).fill(null);
    for (const f of d.lines.features) {
      const r = f.properties.r;
      let bb = this.routeBBox[r] || [Infinity, Infinity, -Infinity, -Infinity];
      for (const [x, y] of f.geometry.coordinates) {
        if (x < bb[0]) bb[0] = x; if (y < bb[1]) bb[1] = y;
        if (x > bb[2]) bb[2] = x; if (y > bb[3]) bb[3] = y;
      }
      this.routeBBox[r] = bb;
    }
    this.routeLabel = d.routes.map(r => (r.long ? `${r.short} · ${r.long}` : r.short));
    this.stopLabel = d.stops.name.map(titleCase);

    // Stop order per route+direction, and each cube row's distance along its route (miles).
    this.rsIndex = new Map();
    const distKey = new Map();
    for (let i = 0; i < rs.r.length; i++) {
      const k = rs.r[i] * 2 + rs.dir[i];
      if (!this.rsIndex.has(k)) this.rsIndex.set(k, []);
      this.rsIndex.get(k).push({ s: rs.s[i], dist: rs.dist_mi[i], seq: rs.seq[i] });
      distKey.set(k * this.nStops + rs.s[i], rs.dist_mi[i]);
    }
    this.rowDist = new Float32Array(N);
    for (let i = 0; i < N; i++) this.rowDist[i] = distKey.get((c.r[i] * 2 + c.dir[i]) * this.nStops + c.s[i]) ?? NaN;
  }

  // Visit every cube row matching the filter.
  // f = {daytype, hours:[h0,h1], route, dir, stop, stops:Set} (null/undefined = any).
  each(f, cb) {
    const { R, D, S, H, T } = this;
    const stops = f.stops || null;
    const ok = i =>
      (f.daytype == null || T[i] === f.daytype) &&
      (f.hours == null || (H[i] >= f.hours[0] && H[i] <= f.hours[1])) &&
      (f.route == null || R[i] === f.route) &&
      (f.dir == null || D[i] === f.dir) &&
      (f.stop == null || S[i] === f.stop) &&
      (stops == null || stops.has(S[i]));
    const viaStop = s => { for (let j = this.stopStart[s]; j < this.stopStart[s + 1]; j++) { const i = this.stopRows[j]; if (ok(i)) cb(i); } };
    if (f.stop != null) viaStop(f.stop);
    else if (f.route != null) { for (let i = this.routeStart[f.route]; i < this.routeStart[f.route + 1]; i++) if (ok(i)) cb(i); }
    else if (stops != null) for (const s of stops) viaStop(s);
    else for (let i = 0; i < this.N; i++) if (ok(i)) cb(i);
  }

  // Bins per group (for quantiles per stop / per mile): returns {n, sum, bins} with bins[k*NB + b].
  groupBins(f, size, keyFn) {
    const n = new Float64Array(size), sum = new Float64Array(size), out = new Float64Array(size * NB);
    const { bins, rowN, rowSum } = this;
    this.each(f, i => {
      const k = keyFn(i);
      if (k < 0) return;
      n[k] += rowN[i];
      sum[k] += rowSum[i];
      const o = k * NB;
      for (let b = 0; b < NB; b++) out[o + b] += bins[b][i];
    });
    return { n, sum, bins: out };
  }

  // Ordered stops of one route + direction: [{s, dist, seq}]
  routeStopList(r, dir) { return this.rsIndex.get(r * 2 + dir) || []; }

  // Grouped sums: keyFn(i) -> integer group in [0, size).
  group(f, size, keyFn) {
    const n = new Float64Array(size), ok = new Float64Array(size), l10 = new Float64Array(size), sum = new Float64Array(size);
    const { rowN, rowOk, rowL10, rowSum } = this;
    this.each(f, i => { const k = keyFn(i); n[k] += rowN[i]; ok[k] += rowOk[i]; l10[k] += rowL10[i]; sum[k] += rowSum[i]; });
    return { n, ok, l10, sum };
  }

  byStop(f) { return this.group(f, this.nStops, i => this.S[i]); }
  byRoute(f) { return this.group(f, this.nRoutes, i => this.R[i]); }
  byRouteHour(f) { return this.group(f, this.nRoutes * 24, i => this.R[i] * 24 + this.H[i]); }

  // Full summary (with bins, for quantiles) for one filter.
  // Calendar date x hour sums from cube_time, for one route or all. Index = t * 24 + hour.
  timeAgg(route) {
    const c = this.cubeTime.cols, N = this.cubeTime.rows, size = this.manifest.cal_dates.length * 24;
    const n = new Float64Array(size), ok = new Float64Array(size), l10 = new Float64Array(size), sum = new Float64Array(size);
    const okB = this.manifest.definitions.on_time.bins, lB = this.manifest.definitions.late10.bins;
    const all = Array.from({ length: NB }, (_, k) => c[`b${k}`]);
    for (let i = 0; i < N; i++) {
      if (route != null && c.r[i] !== route) continue;
      const k = c.t[i] * 24 + c.hour[i];
      for (let b = 0; b < NB; b++) n[k] += all[b][i];
      for (const b of okB) ok[k] += all[b][i];
      for (const b of lB) l10[k] += all[b][i];
      sum[k] += c.sum_delay_s[i];
    }
    return { n, ok, l10, sum };
  }

  summary(f) {
    const b = new Float64Array(NB);
    let n = 0, ok = 0, l10 = 0, sum = 0;
    const { bins, rowN, rowOk, rowL10, rowSum } = this;
    this.each(f, i => {
      n += rowN[i]; ok += rowOk[i]; l10 += rowL10[i]; sum += rowSum[i];
      for (let k = 0; k < NB; k++) b[k] += bins[k][i];
    });
    return { n, ok, l10, sum, bins: b, median: quantileFromBins(b, 0.5), p90: quantileFromBins(b, 0.9) };
  }
}
