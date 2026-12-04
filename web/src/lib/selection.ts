// Shared selection for the All routes page, and the URL format that makes any view a shareable link.
// Routes and stops are written by their NJ Transit ids (not array indexes), so links survive data rebuilds.
//   ?route=166&dir=1&stretch=11.2-16.8&hours=17-19&days=weekday&color=late10&sort=number&view=table&stop=19204
import { METRICS, quantileFromBins } from '@/viz/data.js'

export type Metric = 'ontime' | 'late10' | 'delay'
export type Segment = { dir: number; d0: number; d1: number; stops: Set<number>; from: string; to: string }
export type Sel = {
  daytype: 0 | 1 | null
  metric: Metric
  route: number | null
  dir: number | null
  stop: number | null
  segment: Segment | null
  hours: [number, number] | null
  sort: 'worst' | 'number'
  view: 'heat' | 'table'
}

export const EMPTY: Sel = {
  daytype: null, metric: 'ontime', route: null, dir: null, stop: null, segment: null, hours: null, sort: 'worst', view: 'heat',
}

export const MIN_ROUTE = 100        // arrivals a route needs (in the selection) to be ranked
export const MIN_ROUTE_AT_STOP = 20
export const MIN_KPI = 30
const MIN_PROFILE_STOP = 15          // arrivals a stop needs to appear on the route profile
const MIN_PROFILE_MILE = 200         // ...a mile bucket in the all-routes profile
const MAX_MILE = 40

export const whereF = (s: Sel) =>
  s.stop != null ? { stop: s.stop } : s.segment ? { stops: s.segment.stops } : {}
export const narrowWhere = (s: Sel) => s.stop != null || s.segment != null

export const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 || h === 24 ? 'AM' : 'PM'}`
export const hoursLabel = ([a, b]: [number, number]) => `${hourLabel(a)}–${hourLabel((b + 1) % 24)}`

// A stretch = every stop of the route+direction between two distances (miles).
export function makeSegment(store: any, route: number | null, dir: number | null, d0: number, d1: number): Segment | null {
  if (route == null || dir == null) return null
  const inside = store.routeStopList(route, dir).filter((p: any) => p.dist >= d0 && p.dist <= d1)
  if (inside.length < 2) return null
  return {
    dir, d0, d1, stops: new Set(inside.map((p: any) => p.s)),
    from: store.stopLabel[inside[0].s], to: store.stopLabel[inside.at(-1).s],
  }
}

// The direction with more arrivals for the current days/hours (same rule as the profile).
export function defaultDir(store: any, r: number, st: Pick<Sel, 'daytype' | 'hours'>) {
  const dirs = [0, 1].filter((d) => store.routeStopList(r, d).length)
  let best = dirs[0], bestN = -1
  for (const d of dirs) {
    const n = store.summary({ daytype: st.daytype, hours: st.hours, route: r, dir: d }).n
    if (n > bestN) { bestN = n; best = d }
  }
  return best
}

export function toParams(store: any, s: Sel): URLSearchParams {
  const p = new URLSearchParams()
  if (s.route != null) p.set('route', store.routes[s.route].id)
  if (s.dir != null) p.set('dir', String(s.dir))
  if (s.segment) p.set('stretch', `${s.segment.d0}-${s.segment.d1}`)
  if (s.stop != null) p.set('stop', store.stops.id[s.stop])
  if (s.hours) p.set('hours', `${s.hours[0]}-${s.hours[1]}`)
  if (s.daytype != null) p.set('days', s.daytype === 0 ? 'weekday' : 'weekend')
  if (s.metric !== 'ontime') p.set('color', s.metric)
  if (s.sort !== 'worst') p.set('sort', s.sort)
  if (s.view !== 'heat') p.set('view', s.view)
  return p
}

export function fromParams(store: any, p: URLSearchParams): Sel {
  const next: Sel = { ...EMPTY }
  const r = store.routes.findIndex((x: any) => x.id === p.get('route'))
  if (r >= 0) next.route = r
  const dir = Number(p.get('dir'))
  if (next.route != null && (dir === 0 || dir === 1) && store.routeStopList(next.route, dir).length) next.dir = dir
  const s = store.stops.id.indexOf(p.get('stop'))
  if (s >= 0) next.stop = s
  const hm = /^(\d{1,2})-(\d{1,2})$/.exec(p.get('hours') || '')
  if (hm && +hm[1] <= +hm[2] && +hm[2] <= 23) next.hours = [+hm[1], +hm[2]]
  if (p.get('days') === 'weekday') next.daytype = 0
  if (p.get('days') === 'weekend') next.daytype = 1
  const c = p.get('color') as Metric | null
  if (c && METRICS[c]) next.metric = c
  if (p.get('sort') === 'number') next.sort = 'number'
  if (p.get('view') === 'table') next.view = 'table'
  const sm = /^([\d.]+)-([\d.]+)$/.exec(p.get('stretch') || '')
  if (sm && next.route != null && next.stop == null) {
    const d = next.dir ?? defaultDir(store, next.route, next)
    next.segment = makeSegment(store, next.route, d, +sm[1], +sm[2])
    if (next.segment) next.dir = d
  }
  return next
}

// ---------------------------------------------------------------- profile data

function pointFrom(store: any, a: any, k: number, x: number, extra: object) {
  const NB = store.NB, off = k * NB, b = a.bins
  let ok = 0, l10 = 0
  for (const j of store.manifest.definitions.on_time.bins) ok += b[off + j]
  for (const j of store.manifest.definitions.late10.bins) l10 += b[off + j]
  return { x, n: a.n[k], ok, l10, sum: a.sum[k], med: quantileFromBins(b, 0.5, off), p90: quantileFromBins(b, 0.9, off), ...extra }
}

export type ProfileInfo = { data: any; dirs: { d: number; label: string }[]; dir: number | null; hint: string }

export function profileData(store: any, s: Sel): ProfileInfo {
  const base = { daytype: s.daytype, hours: s.hours }
  if (s.route == null) {
    const a = store.groupBins(base, MAX_MILE + 1, (i: number) => {
      const d = store.rowDist[i]
      return d >= 0 ? Math.min(MAX_MILE, Math.floor(d)) : -1
    })
    const points = []
    for (let k = 0; k <= MAX_MILE; k++) if (a.n[k] >= MIN_PROFILE_MILE) points.push(pointFrom(store, a, k, k, {}))
    return {
      data: { state: s, mode: 'system', points }, dirs: [], dir: null,
      hint: 'All routes together: typical delay by distance from the first stop, with the band reaching the delay that 9 in 10 buses beat. Select a route to see its stops.',
    }
  }
  const r = s.route
  const dirs = [0, 1].filter((d) => store.routeStopList(r, d).length)
  const aggs: Record<number, any> = {}, tot: Record<number, number> = {}
  for (const d of dirs) {
    aggs[d] = store.groupBins({ ...base, route: r, dir: d }, store.nStops, (i: number) => store.S[i])
    tot[d] = aggs[d].n.reduce((x: number, y: number) => x + y, 0)
  }
  const dir = s.dir != null && dirs.includes(s.dir) ? s.dir : dirs.slice().sort((p, q) => tot[q] - tot[p])[0]
  const towards = (d: number) => store.stopLabel[store.routeStopList(r, d).at(-1).s]
  const hint = 'Typical delay at each stop, in order, with the band reaching the delay that 9 in 10 buses beat. Drag across the chart to pick a stretch of the route.'
  if (dir == null) return { data: { state: s, mode: 'route', points: [] }, dirs: [], dir: null, hint }
  const list = store.routeStopList(r, dir), a = aggs[dir]
  const points = list.filter(({ s: st }: any) => a.n[st] >= MIN_PROFILE_STOP)
    .map(({ s: st, dist }: any) => pointFrom(store, a, st, dist, { s: st, label: store.stopLabel[st] }))
  return {
    data: { state: s, mode: 'route', points, dir, ends: [store.stopLabel[list[0].s], towards(dir)] },
    dirs: dirs.map((d) => ({ d, label: `To ${towards(d)}` })), dir, hint,
  }
}

export const fmtCount = (n: number) =>
  n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : n.toLocaleString()
