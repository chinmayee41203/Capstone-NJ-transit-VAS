import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link2, RotateCcw, X } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { KpiTiles } from '@/components/routes/KpiTiles'
import { MetricLegend } from '@/components/routes/MetricLegend'
import { RouteCombobox } from '@/components/routes/RouteCombobox'
import { RoutesMiniMap } from '@/components/routes/RoutesMiniMap'
import { StoryCards, type Story } from '@/components/routes/StoryCards'
import { useCubeStore } from '@/hooks/useCubeStore'
import { cn } from '@/lib/utils'
import {
  fmtCount, fromParams, hoursLabel, makeSegment, MIN_ROUTE, MIN_ROUTE_AT_STOP, narrowWhere, profileData, toParams, whereF,
  type Metric, type Sel,
} from '@/lib/selection'
import { METRICS } from '@/viz/data.js'
import { createMap } from '@/viz/map.js'
import { createHeatmap } from '@/viz/heatmap.js'
import { createProfile } from '@/viz/profile.js'
import { createDist } from '@/viz/dist.js'
import { createDisruptions } from '@/viz/disruptions.js'
import { buildStories } from '@/viz/stories.js'
import { buildHubStories, HUB_AREAS } from '@/viz/hubStories.js'
import { hideTip } from '@/viz/tooltip.js'

export default function AllRoutesPage() {
  const { store, error } = useCubeStore()
  if (error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't load the data</AlertTitle>
        <AlertDescription>{error}. Run scripts/build_data.py, then restart the app.</AlertDescription>
      </Alert>
    )
  }
  if (!store) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-6 w-2/3" />
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-24" />)}</div>
        <div className="grid gap-4 lg:grid-cols-2"><Skeleton className="h-[600px]" /><Skeleton className="h-[600px]" /></div>
      </div>
    )
  }
  return <AllRoutes store={store} />
}

function AllRoutes({ store }: { store: any }) {
  const [params, setParams] = useSearchParams()
  const [sel, setSel] = useState<Sel>(() => fromParams(store, params))
  const selRef = useRef(sel)
  selRef.current = sel
  const lastWritten = useRef(params.toString())
  const set = useCallback((patch: Partial<Sel>) => setSel((prev) => ({ ...prev, ...patch })), [])

  // Keep the URL in sync with the selection (shareable links), and react to links opened from outside.
  useEffect(() => {
    const p = toParams(store, sel)
    const s = p.toString()
    if (s !== lastWritten.current) {
      lastWritten.current = s
      setParams(p, { replace: true })
    }
  }, [sel, store, setParams])
  useEffect(() => {
    const s = params.toString()
    if (s !== lastWritten.current) {
      lastWritten.current = s
      setSel(fromParams(store, params))
    }
  }, [params, store])

  // ---------------------------------------------------------------- the D3 / MapLibre views
  const mapEl = useRef<HTMLDivElement>(null)
  const heatEl = useRef<HTMLDivElement>(null)
  const profEl = useRef<HTMLDivElement>(null)
  const distEl = useRef<HTMLDivElement>(null)
  const distLegendEl = useRef<HTMLDivElement>(null)
  const distNumEl = useRef<HTMLDetailsElement>(null)
  const tlEl = useRef<HTMLDivElement>(null)
  const rankEl = useRef<HTMLDivElement>(null)
  const listEl = useRef<HTMLDivElement>(null)
  const disSumEl = useRef<HTMLParagraphElement>(null)
  const views = useRef<any>(null)
  const [ready, setReady] = useState(false)

  const handlers = useMemo(() => {
    let hoverR: number | null = null, hoverS: number | null = null
    return {
      onRoute: (r: number) => set({ route: selRef.current.route === r ? null : r, dir: null, segment: null }),
      onStop: (s: number) => set({ stop: selRef.current.stop === s ? null : s }),
      onHours: (h: [number, number] | null) => set({ hours: h }),
      onSegment: (seg: any) => set({
        segment: seg ? makeSegment(store, selRef.current.route, seg.dir, seg.d0, seg.d1) : null, stop: null,
        ...(seg ? { dir: seg.dir } : {}),
      }),
      onPickRoute: (r: number) => { if (selRef.current.route !== r) set({ route: r, dir: null, segment: null }) },
      onRouteHover: (r: number | null) => {
        if (r === hoverR || !views.current) return
        hoverR = r
        views.current.map.hoverRoute(r)
        views.current.heat.hoverRoute(r)
      },
      onStopHover: (s: number | null) => {
        if (s === hoverS || !views.current) return
        hoverS = s
        views.current.map.hoverStop(s)
        views.current.profile.hoverStop(s)
      },
    }
  }, [set, store])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const map = await createMap(mapEl.current, store, handlers)
      if (cancelled) return
      views.current = {
        map,
        heat: createHeatmap(heatEl.current, store, handlers),
        profile: createProfile(profEl.current, store, handlers),
        dist: createDist(distEl.current, distLegendEl.current, distNumEl.current, handlers),
        disrupt: createDisruptions(
          { timeline: tlEl.current, rank: rankEl.current, list: listEl.current, summary: disSumEl.current }, store, handlers),
      }
      setReady(true)
    })()
    return () => { cancelled = true; hideTip() }
  }, [store, handlers])

  // ---------------------------------------------------------------- everything derived from the selection
  const d = useMemo(() => {
    const base = { daytype: sel.daytype }
    const full = { ...base, hours: sel.hours, route: sel.route, ...whereF(sel) }
    const sum = store.summary(full)
    const byStop = store.byStop({ ...base, hours: sel.hours, route: sel.route })
    const routeTotals = store.byRoute({ ...base, hours: sel.hours, ...whereF(sel) })
    const cells = store.byRouteHour({ ...base, ...whereF(sel) })
    const m = METRICS[sel.metric]
    const minN = narrowWhere(sel) ? MIN_ROUTE_AT_STOP : MIN_ROUTE
    const rows: number[] = []
    for (let r = 0; r < store.nRoutes; r++) if (routeTotals.n[r] >= minN || r === sel.route) rows.push(r)
    const val = (r: number) =>
      routeTotals.n[r] ? m.value(routeTotals.n[r], routeTotals.ok[r], routeTotals.l10[r], routeTotals.sum[r]) : NaN
    if (sel.sort === 'worst') {
      const sign = m.better === 'higher' ? 1 : -1
      rows.sort((a, b) => sign * (val(a) - val(b)) || a - b)
    }
    const narrowed = sel.route != null || narrowWhere(sel)
    const cmp = narrowed ? store.summary({ ...base, hours: sel.hours }).bins : null
    return { sum, byStop, routeTotals, cells, rows, profile: profileData(store, sel), cmp }
  }, [sel, store])

  useEffect(() => {
    if (!ready || !views.current) return
    hideTip()
    const v = views.current
    v.map.update(sel, d.byStop, d.routeTotals)
    v.heat.update({ state: sel, rows: d.rows, cells: d.cells, totals: d.routeTotals })
    v.profile.update(d.profile.data)
    v.dist.update({ sel: d.sum.bins, cmp: d.cmp, cmpLabel: 'All routes, same days & hours' })
    v.disrupt.update(sel)
  }, [ready, sel, d])

  const [storyHub, setStoryHub] = useState('all')
  const storyHubs = useMemo(() => [{ key: 'all', label: 'All of NJ' }, ...HUB_AREAS.map((h) => ({ key: h.key, label: h.name }))], [])
  const stories = useMemo(
    () => (storyHub === 'all' ? buildStories(store) : buildHubStories(store, storyHub)) as Story[], [store, storyHub])
  const showStory = (s: Story) => {
    setParams(new URLSearchParams(s.hash))
    setTimeout(() => document.getElementById(s.target)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80)
  }

  const [copied, setCopied] = useState(false)
  const copyLink = async () => {
    try { await navigator.clipboard.writeText(location.href) } catch { window.prompt('Copy this link:', location.href) }
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }

  const man = store.manifest
  const full = man.dates.filter((x: any) => !x.partial)
  const fmtD = (s: string) => new Date(`${s}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  const scope = [
    sel.route != null ? `Route ${store.routeLabel[sel.route]}` : 'All routes',
    sel.stop != null ? `at ${store.stopLabel[sel.stop]}` : sel.segment ? `${sel.segment.from} → ${sel.segment.to}` : null,
    sel.daytype == null ? 'all days' : sel.daytype === 0 ? 'weekdays' : 'weekends',
    sel.hours ? hoursLabel(sel.hours) : 'all hours',
  ].filter(Boolean).join(' · ')

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">All routes</h2>
        <p className="text-sm text-muted-foreground">
          NJ Transit buses, {fmtD(man.dates[0].date)}–{fmtD(man.dates.at(-1).date)} {man.dates.at(-1).date.slice(0, 4)}:{' '}
          {fmtCount(man.counts.arrivals)} observed arrivals at {man.counts.stops.toLocaleString()} stops on {man.counts.routes} routes.{' '}
          {full.length} full days ({full.filter((x: any) => !x.weekend).length} weekdays, {full.filter((x: any) => x.weekend).length} weekend days).
        </p>
      </div>
        <RoutesMiniMap routes={man.counts.routes} />
      </div>

      <StoryCards stories={stories} onShow={showStory} hubs={storyHubs} hub={storyHub} onHubChange={setStoryHub} />

      {/* One filter row above everything it scopes */}
      <div className="sticky top-[61px] z-30 -mx-4 flex flex-wrap items-center gap-2 border-b bg-background/95 px-4 py-3 backdrop-blur">
        <ToggleGroup type="single" variant="outline" size="sm" value={sel.daytype == null ? 'all' : String(sel.daytype)}
          onValueChange={(v) => v && set({ daytype: v === 'all' ? null : (Number(v) as 0 | 1) })} aria-label="Days">
          <ToggleGroupItem value="all">All days</ToggleGroupItem>
          <ToggleGroupItem value="0">Weekdays</ToggleGroupItem>
          <ToggleGroupItem value="1">Weekends</ToggleGroupItem>
        </ToggleGroup>
        <Select value={sel.metric} onValueChange={(v) => set({ metric: v as Metric })}>
          <SelectTrigger size="sm" className="w-52" aria-label="Color by"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ontime">Color by on-time %</SelectItem>
            <SelectItem value="late10">Color by % more than 10 min late</SelectItem>
            <SelectItem value="delay">Color by average delay</SelectItem>
          </SelectContent>
        </Select>
        <RouteCombobox labels={store.routeLabel} value={sel.route}
          onChange={(r) => set({ route: r, dir: null, segment: null })} />
        {sel.hours && (
          <Badge variant="secondary" className="gap-1 pr-1">Hours <b>{hoursLabel(sel.hours)}</b>
            <button type="button" aria-label="Clear hours" className="rounded-full p-0.5 hover:bg-background" onClick={() => set({ hours: null })}><X className="size-3" /></button>
          </Badge>
        )}
        {sel.stop != null && (
          <Badge variant="secondary" className="gap-1 pr-1">Stop <b className="max-w-56 truncate">{store.stopLabel[sel.stop]}</b>
            <button type="button" aria-label="Clear stop" className="rounded-full p-0.5 hover:bg-background" onClick={() => set({ stop: null })}><X className="size-3" /></button>
          </Badge>
        )}
        {sel.segment && (
          <Badge variant="secondary" className="gap-1 pr-1">Stretch <b className="max-w-72 truncate">{sel.segment.from} → {sel.segment.to}</b>
            <button type="button" aria-label="Clear stretch" className="rounded-full p-0.5 hover:bg-background" onClick={() => set({ segment: null })}><X className="size-3" /></button>
          </Badge>
        )}
        <div className="ml-auto flex gap-1">
          <Button variant="ghost" size="sm" onClick={() => set({ daytype: null, route: null, dir: null, stop: null, segment: null, hours: null })}>
            <RotateCcw /> Reset
          </Button>
          <Button variant="ghost" size="sm" onClick={copyLink}><Link2 /> {copied ? 'Link copied' : 'Copy link'}</Button>
        </div>
      </div>

      <KpiTiles s={d.sum} />
      <p className="-mt-2 text-sm text-muted-foreground">Showing: {scope}</p>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>Where</CardTitle>
            <CardDescription>Each dot is a stop. Click a stop to see its routes, or click a route line to select it.</CardDescription>
            <CardAction><MetricLegend metric={sel.metric} /></CardAction>
          </CardHeader>
          <CardContent><div id="map" ref={mapEl} role="region" aria-label="Map of stops colored by reliability" /></CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader>
            <CardTitle id="heat-title" className="scroll-mt-40">When</CardTitle>
            <CardDescription>Rows are routes, columns are the hour of the scheduled arrival. Drag across the hour axis to pick a time window.</CardDescription>
            <CardAction className="flex flex-wrap justify-end gap-2">
              <ToggleGroup type="single" variant="outline" size="sm" value={sel.sort} onValueChange={(v) => v && set({ sort: v as Sel['sort'] })} aria-label="Sort routes">
                <ToggleGroupItem value="worst">Worst first</ToggleGroupItem>
                <ToggleGroupItem value="number">By number</ToggleGroupItem>
              </ToggleGroup>
              <ToggleGroup type="single" variant="outline" size="sm" value={sel.view} onValueChange={(v) => v && set({ view: v as Sel['view'] })} aria-label="View as">
                <ToggleGroupItem value="heat">Heatmap</ToggleGroupItem>
                <ToggleGroupItem value="table">Table</ToggleGroupItem>
              </ToggleGroup>
            </CardAction>
          </CardHeader>
          <CardContent>
            <div id="heat" ref={heatEl} className={cn(sel.view !== 'heat' && 'hidden')} />
            {sel.view === 'table' && (
              <div className="h-[600px] overflow-auto rounded-md border">
                <Table>
                  <TableHeader className="sticky top-0 bg-card">
                    <TableRow>
                      <TableHead>Route</TableHead><TableHead>Name</TableHead>
                      <TableHead className="text-right">Arrivals</TableHead><TableHead className="text-right">On time</TableHead>
                      <TableHead className="text-right">&gt; 10 min late</TableHead><TableHead className="text-right">Avg delay</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {d.rows.map((r) => {
                      const t = d.routeTotals, n = t.n[r]
                      return (
                        <TableRow key={r} data-state={r === sel.route ? 'selected' : undefined} className="cursor-pointer"
                          tabIndex={0} onClick={() => handlers.onRoute(r)} onKeyDown={(e) => e.key === 'Enter' && handlers.onRoute(r)}>
                          <TableCell className="font-medium">{store.routes[r].short}</TableCell>
                          <TableCell className="max-w-64 truncate">{store.routes[r].long}</TableCell>
                          <TableCell className="text-right tabular-nums">{n.toLocaleString()}</TableCell>
                          <TableCell className="text-right tabular-nums">{n ? `${Math.round((100 * t.ok[r]) / n)}%` : '–'}</TableCell>
                          <TableCell className="text-right tabular-nums">{n ? `${Math.round((100 * t.l10[r]) / n)}%` : '–'}</TableCell>
                          <TableCell className="text-right tabular-nums">{n ? `${(t.sum[r] / n / 60).toFixed(1)} min` : '–'}</TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader>
            <CardTitle id="prof-title" className="scroll-mt-40">Along the route</CardTitle>
            <CardDescription>{d.profile.hint}</CardDescription>
            {d.profile.dirs.length > 1 && (
              <CardAction>
                <ToggleGroup type="single" variant="outline" size="sm" value={String(d.profile.dir)}
                  onValueChange={(v) => v && set({ dir: Number(v), segment: null })} aria-label="Direction">
                  {d.profile.dirs.map((x) => <ToggleGroupItem key={x.d} value={String(x.d)} className="max-w-56 truncate">{x.label}</ToggleGroupItem>)}
                </ToggleGroup>
              </CardAction>
            )}
          </CardHeader>
          <CardContent><div id="profile" ref={profEl} /></CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>How late</CardTitle>
            <CardDescription>Share of arrivals in each delay band for the current selection.</CardDescription>
            <CardAction><div ref={distLegendEl} className="viz-legend" /></CardAction>
          </CardHeader>
          <CardContent>
            <div id="dist" ref={distEl} />
            <details ref={distNumEl} className="numbers viz-table mt-2"><summary>Show the numbers</summary></details>
          </CardContent>
        </Card>

        <Card className="min-w-0 lg:col-span-2">
          <CardHeader>
            <CardTitle id="dis-title" className="scroll-mt-40">Disruptions</CardTitle>
            <CardDescription>
              Day by day: reliability each hour, trips NJ Transit announced as cancelled, and delay and detour alerts.
              Click a cancellation or a single-route alert to select that route. Alerts are per route, so a selected stop or stretch doesn't change this panel.
            </CardDescription>
            <CardAction>
              {/* Clears what this panel listens to: the route (with its direction and stretch), the days and the hours. */}
              <Button variant="outline" size="sm" disabled={sel.route == null && sel.daytype == null && !sel.hours}
                onClick={() => set({ route: null, dir: null, segment: null, daytype: null, hours: null })}>
                <RotateCcw /> Reset
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <p ref={disSumEl} className="text-sm" />
            <div id="timeline" ref={tlEl} />
            <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
              <div ref={rankEl} className="dis-panel" />
              <div ref={listEl} className="dis-panel viz-table" />
            </div>
          </CardContent>
        </Card>
      </div>

      <footer className="flex flex-col gap-1 text-xs text-muted-foreground">
        <p>Arrival times are inferred from NJ Transit's real-time feed: a stop drops out of the feed once the bus passes it, and the last prediction before that is taken as the actual arrival.</p>
        <p>On time means 1 minute early to 5 minutes late. Hours are the scheduled arrival time. Stops and cells with fewer than 30 arrivals are not rated (15 for stops when one route is selected), and routes need 100 arrivals in the selection to be listed (20 at a single stop). Typical delay and the buffer are interpolated from delay bands, so they are approximate.</p>
        <p>Partial days: {man.dates.filter((x: any) => x.partial).map((x: any) => `${x.dow} ${fmtD(x.date)}`).join(', ') || 'none'}. Thanksgiving (Thu Nov 26) ran reduced service and is counted as an ordinary day. Source: NJ Transit developer API (GTFS-Realtime).</p>
      </footer>
    </div>
  )
}
