import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { AlertTriangle, BusFront, CalendarClock, Clock, Gauge, Ticket, Timer, Users, Wrench } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceArea, XAxis, YAxis } from 'recharts'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'
import { StoryCards, type Story } from '@/components/routes/StoryCards'
import { MyRoutesMap } from '@/components/personal/MyRoutesMap'
import { buildPersonalQuestions, scrollToTarget } from '@/lib/questions'

/* eslint-disable @typescript-eslint/no-explicit-any */
type Route = any
type Data = { built: string; data_from: string; data_to: string; timetable_days: string[]; fare_tables: any; fare_effective: string; fare_sources: any; routes: Route[] }

const hourTick = (h: number) => (h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`)
const hourLong = (h: number) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`
const fmtDate = (s: string, opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }) =>
  new Date(`${s}T12:00:00`).toLocaleDateString('en-US', opts)
const titleCase = (s: string) => s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\b(At|And|Of|To|Via)\b/g, (m) => m.toLowerCase())
const money = (v: number) => `$${v.toFixed(2)}`
const RUSH = [[6, 9], [16, 19]]

function useData() {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    fetch('./data/personal.json').then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))).then(setData).catch((e) => setError(e.message))
  }, [])
  return { data, error }
}

function Stat({ icon: Icon, label, value, unit, foot }: { icon: any; label: string; value: string | null; unit?: string; foot?: string }) {
  return (
    <Card className="gap-1 py-4">
      <CardContent className="px-4">
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground"><Icon className="size-3.5" />{label}</div>
        <div className="mt-1 text-2xl font-semibold tracking-tight">
          {value ?? '–'}{value != null && unit && <span className="ml-1 text-sm font-medium text-muted-foreground">{unit}</span>}
        </div>
        {foot && <div className="mt-0.5 text-xs text-muted-foreground">{foot}</div>}
      </CardContent>
    </Card>
  )
}

function RushBands({ y0, y1 }: { y0?: number; y1?: number }) {
  return <>{RUSH.map(([a, b]) => <ReferenceArea key={a} x1={a} x2={b - 1} y1={y0} y2={y1} fill="var(--muted)" fillOpacity={0.6} />)}</>
}

export default function PersonalPage() {
  const { data, error } = useData()
  const [params, setParams] = useSearchParams()
  const key = params.get('route') ?? '119'
  const days: 'weekday' | 'weekend' = params.get('days') === 'weekend' ? 'weekend' : 'weekday'
  const setParam = (k: string, v: string) => { const p = new URLSearchParams(params); p.set(k, v); setParams(p, { replace: true }) }
  const setKey = (v: string) => setParam('route', v)
  const setDays = (v: string) => setParam('days', v)
  const r: Route | undefined = useMemo(() => data?.routes.find((x) => x.key === key) ?? data?.routes.find((x) => x.key === '119'), [data, key])
  const questions = useMemo(() => (data ? buildPersonalQuestions(data) : []), [data])
  const showQuestion = (s: Story) => {
    setParams(new URLSearchParams(s.hash))
    scrollToTarget(s.target)
  }

  if (error) return <Alert variant="destructive"><AlertTitle>Couldn't load your routes</AlertTitle><AlertDescription>{error}. Run scripts/build_personal.py.</AlertDescription></Alert>
  if (!data || !r) return <div className="flex flex-col gap-4"><Skeleton className="h-8 w-1/2" /><Skeleton className="h-28" /><div className="grid gap-4 lg:grid-cols-2"><Skeleton className="h-80" /><Skeleton className="h-80" /></div></div>

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Independent Analysis</h2>
        <p className="text-sm text-muted-foreground">
          The buses I use: 87, 119, 126, 85, 88 (with 88C) and 2. Based on {fmtDate(data.data_from)}–{fmtDate(data.data_to)} 2026 of NJ Transit's live bus feed.
        </p>
      </div>

      <StoryCards stories={questions} onShow={showQuestion} hint="Questions about the buses I ride. “Show me” opens the route and the card with the answer." />

      <MyRoutesMap routeKey={r.key} onSelect={setKey} keys={data.routes.map((x) => x.key)} />

      <Overview data={data} selected={r.key} onSelect={setKey} />

      <div className="sticky top-[61px] z-30 -mx-4 flex flex-wrap items-center gap-3 border-b bg-background/95 px-4 py-3 backdrop-blur">
        <ToggleGroup type="single" variant="outline" value={r.key} onValueChange={(v) => v && setKey(v)} aria-label="Route">
          {data.routes.map((x) => <ToggleGroupItem key={x.key} value={x.key} className="px-3 font-semibold">{x.key}</ToggleGroupItem>)}
        </ToggleGroup>
        <div className="min-w-0 text-sm"><b>{r.label}</b> <span className="text-muted-foreground">{r.name}{r.variant ? ' · the route 88 trips that run via Central Ave' : ''}</span></div>
        <ToggleGroup type="single" variant="outline" size="sm" className="ml-auto" value={days} onValueChange={(v) => v && setDays(v as any)} aria-label="Days">
          <ToggleGroupItem value="weekday">Weekdays</ToggleGroupItem>
          <ToggleGroupItem value="weekend">Weekends</ToggleGroupItem>
        </ToggleGroup>
      </div>

      <RouteStats r={r} />

      <div className="grid gap-4 lg:grid-cols-2">
        <PeakCard r={r} days={days} />
        <DelayCard r={r} days={days} />
        <CrowdCard r={r} days={days} />
        <LateCard r={r} />
        <BreakdownCard r={r} span={`${fmtDate(data.data_from)} and ${fmtDate(data.data_to)}`} />
        <HandlingCard r={r} />
      </div>
      <TimetableCard r={r} data={data} />
      {r.fares ? <FareCard key={r.key} r={r} data={data} /> : (
        <Alert><Ticket /><AlertTitle>Fares</AlertTitle><AlertDescription>88C trips use route 88's fares: select 88 to see the zones.</AlertDescription></Alert>
      )}

      <footer className="flex flex-col gap-1 text-xs text-muted-foreground">
        <p>On time means 1 minute early to 5 minutes late. Hours are scheduled times. Rush hours are 6–9 AM and 4–7 PM, shaded on the charts.</p>
        <p>Crowding: NJ Transit only reports "full" or "seats available", so crowding is the share of the time the bus reported full. There are no passenger counts.</p>
        <p>Vanished trips: buses that stopped reporting with 5+ stops still ahead. That's a breakdown, a mid-route cancellation, or lost tracking; the data can't tell which.</p>
      </footer>
    </div>
  )
}

// ---------------------------------------------------------------- overview of all routes
function Overview({ data, selected, onSelect }: { data: Data; selected: string; onSelect: (k: string) => void }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>My routes at a glance</CardTitle>
        <CardDescription>Weekdays and weekends combined. Click a row to open that route.</CardDescription>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Route</TableHead><TableHead>Name</TableHead>
              <TableHead className="text-right">On time</TableHead><TableHead className="text-right">Typical delay</TableHead>
              <TableHead className="text-right">9 in 10 within</TableHead><TableHead className="text-right">Buses every</TableHead>
              <TableHead className="text-right">Full trip</TableHead><TableHead className="text-right">Full-trip fare</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.routes.map((x) => {
              const fr = x.fares ?? data.routes.find((y) => y.key === x.route)?.fares
              const zones = fr?.end_to_end_zones
              const table = fr && (fr.table?.includes('interstate') ? 'interstate' : 'intrastate')
              const price = zones && table ? data.fare_tables[table].zones.find((z: any) => z.zones === zones)?.adult : null
              const tt = x.travel_time?.length ? Math.max(...x.travel_time.map((t: any) => t.median_trip_min)) : null
              return (
                <TableRow key={x.key} data-state={x.key === selected ? 'selected' : undefined} className="cursor-pointer" onClick={() => onSelect(x.key)}>
                  <TableCell className="font-semibold">{x.label}</TableCell>
                  <TableCell className="max-w-64 truncate text-muted-foreground">{x.name}</TableCell>
                  <TableCell className="text-right tabular-nums">{x.summary?.on_time_pct?.toFixed(0)}%</TableCell>
                  <TableCell className="text-right tabular-nums">{x.summary?.median_delay_min?.toFixed(1)} min</TableCell>
                  <TableCell className="text-right tabular-nums">{x.summary?.p90_delay_min?.toFixed(0)} min</TableCell>
                  <TableCell className="text-right tabular-nums">{x.daytime_headway_min ? `${x.daytime_headway_min} min` : '–'}</TableCell>
                  <TableCell className="text-right tabular-nums">{tt ? `${tt} min` : '–'}</TableCell>
                  <TableCell className="text-right tabular-nums">{price ? `${money(price)}${table === 'interstate' ? ' to NY' : ''}` : '–'}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------- headline numbers for the selected route
function RouteStats({ r }: { r: Route }) {
  const s = r.summary
  const wd = r.trips_per_day.filter((t: any) => t.days === 'weekday').reduce((a: number, t: any) => a + t.trips_per_day, 0)
  const tt = r.travel_time.length ? Math.max(...r.travel_time.map((t: any) => t.median_trip_min)) : null
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <Stat icon={Gauge} label="On time" value={s ? s.on_time_pct.toFixed(0) : null} unit="%" foot="1 min early to 5 min late" />
      <Stat icon={Clock} label="Typical delay" value={s ? s.median_delay_min.toFixed(1) : null} unit="min" foot={`9 in 10 within ${s?.p90_delay_min?.toFixed(0)} min`} />
      <Stat icon={AlertTriangle} label="Worst rush hour" value={r.rush_peak_hour != null ? hourLong(r.rush_peak_hour) : null} foot="Highest typical delay, weekdays" />
      <Stat icon={BusFront} label="Buses every" value={r.daytime_headway_min ? String(r.daytime_headway_min) : null} unit="min" foot={`${wd} trips a weekday, both ways`} />
      <Stat icon={Timer} label="Full trip takes" value={tt ? String(tt) : null} unit="min" foot="Typical, end to end" />
      <Stat icon={CalendarClock} label="Timetable last changed" value={r.timetable_issued ? fmtDate(r.timetable_issued, { month: 'short', day: 'numeric', year: 'numeric' }) : null} foot="Issue date on NJ Transit's timetable" />
    </div>
  )
}

// ---------------------------------------------------------------- peak times / frequency
const peakConfig = { trips: { label: 'Trips leaving per hour', color: 'var(--accent)' } } satisfies ChartConfig
function PeakCard({ r, days }: { r: Route; days: string }) {
  const rows = Array.from({ length: 24 }, (_, h) => ({ h, trips: r.starts_per_hour.find((x: any) => x.days === days && x.h === h)?.trips_per_day ?? 0 }))
  const top = [...rows].sort((a, b) => b.trips - a.trips).slice(0, 3).filter((x) => x.trips > 0)
  const pd = (d: string) => r.trips_per_day.filter((t: any) => t.days === d)
  return (
    <Card>
      <CardHeader>
        <CardTitle>Peak times and frequency</CardTitle>
        <CardDescription>
          Trips leaving their first stop each hour, both directions, on a typical {days === 'weekday' ? 'weekday' : 'weekend day'}.
          {top.length > 0 && <> Busiest: {top.map((t) => hourLong(t.h)).join(', ')}.</>}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <ChartContainer config={peakConfig} className="aspect-auto h-56 w-full">
          <BarChart data={rows} margin={{ left: -16, right: 4 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="h" tickFormatter={hourTick} interval={2} tickLine={false} axisLine={false} />
            <YAxis tickLine={false} axisLine={false} allowDecimals={false} />
            <ChartTooltip content={<ChartTooltipContent labelFormatter={(_, p) => hourLong(p?.[0]?.payload?.h ?? 0)} />} />
            <Bar dataKey="trips" fill="var(--color-trips)" radius={[3, 3, 0, 0]} />
          </BarChart>
        </ChartContainer>
        <div className="grid grid-cols-3 gap-2 text-xs">
          {[['weekday', 'Weekday'], ['saturday', 'Saturday'], ['sunday', 'Sunday']].map(([k, label]) => (
            <div key={k} className="rounded-md bg-muted px-2 py-1.5">
              <div className="text-muted-foreground">{label}</div>
              {pd(k).map((t: any) => (
                <div key={t.dir} className="flex justify-between gap-2"><span className="truncate">to {titleCase(r.directions.find((d: any) => d.dir === t.dir)?.towards ?? '')}</span><b className="tabular-nums">{t.trips_per_day}</b></div>
              ))}
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------- delay through the day
const delayConfig = {
  median_delay_min: { label: 'Typical delay (median)', color: 'var(--accent)' },
  p90_delay_min: { label: '9 in 10 buses within', color: 'var(--text-secondary)' },
} satisfies ChartConfig
function DelayCard({ r, days }: { r: Route; days: string }) {
  const rows = r.hourly.filter((x: any) => x.days === days && x.arrivals >= 100)
  const rush = rows.filter((x: any) => (x.h >= 6 && x.h < 9) || (x.h >= 16 && x.h < 19))
  const worst = [...rush].sort((a: any, b: any) => b.median_delay_min - a.median_delay_min)[0]
  return (
    <Card id="delay-card" className="scroll-mt-32">
      <CardHeader>
        <CardTitle>Delay during the day</CardTitle>
        <CardDescription>
          Minutes late at the stops, by scheduled hour. Shaded: rush hours.
          {worst && <> Worst rush hour: <b className="text-foreground">{hourLong(worst.h)}</b>, typically {worst.median_delay_min.toFixed(1)} min late, {worst.on_time_pct.toFixed(0)}% on time.</>}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ChartContainer config={delayConfig} className="aspect-auto h-64 w-full">
          <LineChart data={rows} margin={{ left: -12, right: 8 }}>
            <CartesianGrid vertical={false} />
            <RushBands />
            <XAxis dataKey="h" type="number" domain={[0, 23]} ticks={[0, 3, 6, 9, 12, 15, 18, 21]} tickFormatter={hourTick} tickLine={false} axisLine={false} />
            <YAxis tickLine={false} axisLine={false} unit=" m" domain={[(min: number) => Math.min(0, Math.floor(min)), 'auto']} allowDecimals={false} />
            <ChartTooltip content={<ChartTooltipContent labelFormatter={(_, p) => hourLong(p?.[0]?.payload?.h ?? 0)} />} />
            <ChartLegend content={<ChartLegendContent />} />
            <Line dataKey="median_delay_min" stroke="var(--color-median_delay_min)" strokeWidth={2} dot={false} />
            <Line dataKey="p90_delay_min" stroke="var(--color-p90_delay_min)" strokeWidth={2} dot={false} />
          </LineChart>
        </ChartContainer>
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------- crowding
const crowdConfig = { full_pct: { label: 'Time reported full', color: 'var(--accent)' } } satisfies ChartConfig
function CrowdCard({ r, days }: { r: Route; days: string }) {
  const rows = r.crowding.filter((x: any) => x.days === days)
  const top = [...rows].sort((a: any, b: any) => b.full_pct - a.full_pct).slice(0, 3)
  return (
    <Card id="crowd-card" className="scroll-mt-32">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Users className="size-4" />When it's most crowded</CardTitle>
        <CardDescription>
          Share of the time the bus reported itself <b className="text-foreground">full</b>, by hour.
          {top.length > 0 && <> Most often full: {top.map((t: any) => `${hourLong(t.h)} (${t.full_pct.toFixed(1)}%)`).join(', ')}.</>}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <ChartContainer config={crowdConfig} className="aspect-auto h-52 w-full">
          <BarChart data={rows} margin={{ left: -16, right: 4 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="h" type="number" domain={[-0.5, 23.5]} ticks={[0, 3, 6, 9, 12, 15, 18, 21]} tickFormatter={hourTick} tickLine={false} axisLine={false} />
            <YAxis tickLine={false} axisLine={false} unit="%" />
            <ChartTooltip content={<ChartTooltipContent labelFormatter={(_, p) => hourLong(p?.[0]?.payload?.h ?? 0)} />} />
            <Bar dataKey="full_pct" fill="var(--color-full_pct)" radius={[3, 3, 0, 0]} />
          </BarChart>
        </ChartContainer>
        {r.crowding_by_direction.length > 0 && (
          <div className="text-xs text-muted-foreground">
            Weekday rush hours, fuller direction first:{' '}
            {r.crowding_by_direction.slice(0, 3).map((x: any, i: number) => <span key={x.headsign}>{i > 0 && ' · '}<b className="text-foreground">{titleCase(x.headsign)}</b> {x.full_pct.toFixed(1)}%</span>)}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------- late to hubs / end of line, with reported causes
function LateCard({ r }: { r: Route }) {
  const periods = ['AM rush', 'PM rush', 'other hours']
  const hubs = [...new Set(r.hub_arrivals.map((x: any) => x.hub))] as string[]
  const cell = (row: any) => row ? <><b className="tabular-nums">{row.median_delay_min.toFixed(1)} min</b> <span className="text-muted-foreground tabular-nums">· {row.on_time_pct.toFixed(0)}% on time</span></> : '–'
  return (
    <Card>
      <CardHeader>
        <CardTitle>Late arriving at hubs and at the last stop</CardTitle>
        <CardDescription>Weekdays. Typical delay on arrival, and the share on time.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader><TableRow><TableHead>Arriving at</TableHead>{periods.map((p) => <TableHead key={p}>{p}</TableHead>)}</TableRow></TableHeader>
            <TableBody>
              {hubs.map((h) => (
                <TableRow key={h}><TableCell className="font-medium">{h}</TableCell>{periods.map((p) => <TableCell key={p}>{cell(r.hub_arrivals.find((x: any) => x.hub === h && x.period === p))}</TableCell>)}</TableRow>
              ))}
              <TableRow><TableCell className="font-medium">Last stop of the trip</TableCell>{periods.map((p) => <TableCell key={p}>{cell(r.end_of_line.find((x: any) => x.period === p))}</TableCell>)}</TableRow>
            </TableBody>
          </Table>
        </div>
        {r.delay_growth.length > 0 && (
          <div className="text-sm">
            <div className="mb-1 font-medium">Where the delay gets added</div>
            <ul className="space-y-1 text-muted-foreground">
              {r.delay_growth.filter((_: any, i: number) => i % 2 === 0).map((g: any) => (
                <li key={`${g.dir}${g.to_stop}`}>Toward {titleCase(r.directions.find((d: any) => d.dir === g.dir)?.towards ?? '')}: <b className="text-foreground">{titleCase(g.from_stop)} → {titleCase(g.to_stop)}</b> adds about {g.gain_min} min.</li>
              ))}
            </ul>
          </div>
        )}
        <div className="text-sm">
          <div className="mb-1 font-medium">Why, when NJ Transit reported it</div>
          {r.causes.length ? (
            <div className="flex flex-wrap gap-1.5">
              {[...r.causes].sort((a: any, b: any) => b.alerts - a.alerts).map((c: any) => <Badge key={c.cause} variant="secondary">{c.cause} <span className="text-muted-foreground">· {c.alerts}</span></Badge>)}
            </div>
          ) : <p className="text-muted-foreground">{r.variant ? 'Alerts are posted for route 88 as a whole: select 88.' : 'No causes reported in NJ Transit alerts for this route.'}</p>}
          <p className="mt-1 text-xs text-muted-foreground">Number of NJ Transit alerts mentioning each cause, Nov–Dec 2026.</p>
        </div>
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------- breakdowns: wait for the next bus
function BreakdownCard({ r, span }: { r: Route; span: string }) {
  const v = r.vanished
  return (
    <Card id="breakdown-card" className="scroll-mt-32">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Wrench className="size-4" />If a bus breaks down</CardTitle>
        <CardDescription>Buses that stopped reporting mid-route (5+ stops still ahead), and how long until the next bus of the same route reached the next stop.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-md bg-muted p-3"><div className="text-xs text-muted-foreground">Vanished mid-route</div><div className="text-xl font-semibold tabular-nums">{v.trips}</div><div className="text-xs text-muted-foreground">of {v.of_runs.toLocaleString()} trips</div></div>
          <div className="rounded-md bg-muted p-3"><div className="text-xs text-muted-foreground">Next bus, typically</div><div className="text-xl font-semibold tabular-nums">{v.median_wait_min != null ? `${v.median_wait_min} min` : '–'}</div><div className="text-xs text-muted-foreground">after the missing bus was due</div></div>
          <div className="rounded-md bg-muted p-3"><div className="text-xs text-muted-foreground">Worst cases</div><div className="text-xl font-semibold tabular-nums">{v.p90_wait_min != null ? `${v.p90_wait_min} min` : '–'}</div><div className="text-xs text-muted-foreground">9 in 10 within this</div></div>
        </div>
        <p className="text-muted-foreground">
          {v.trips === 0 ? 'No trips vanished mid-route in this period.' : <>
            Normally a bus comes every <b className="text-foreground">{r.daytime_headway_min ?? '?'} min</b> in the daytime. When one vanished, the next one arrived within 20 minutes {v.within_20_pct != null ? <b className="text-foreground">{v.within_20_pct.toFixed(0)}%</b> : '–'} of the time.
            {v.trips < 10 && ' Only a handful of cases in this period, so treat these as rough.'}
          </>}
        </p>
        {r.cancellations > 0 && <p className="text-muted-foreground">NJ Transit also announced <b className="text-foreground">{r.cancellations}</b> cancelled trip{r.cancellations > 1 ? 's' : ''} on this route between {span}.</p>}
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------- how delays are handled
function HandlingCard({ r }: { r: Route }) {
  const h = r.handling
  if (!h) return null
  const Row = ({ label, value, note }: { label: string; value: string; note: string }) => (
    <div className="flex items-start justify-between gap-4 border-b py-2 last:border-0">
      <div><div className="font-medium">{label}</div><div className="text-xs text-muted-foreground">{note}</div></div>
      <div className="text-lg font-semibold tabular-nums whitespace-nowrap">{value}</div>
    </div>
  )
  return (
    <Card id="handling-card" className="scroll-mt-32">
      <CardHeader>
        <CardTitle>How delays are handled</CardTitle>
        <CardDescription>What happens to a late bus, from following every trip in this period. Dispatcher actions themselves aren't recorded.</CardDescription>
      </CardHeader>
      <CardContent className="text-sm">
        <Row label="Late starts that recover on the road" value={`${h.late_start_ended_on_time_pct?.toFixed(0)}%`} note={`Of ${h.late_starts?.toLocaleString()} trips that started 5+ min late, the share that finished on time. ${h.late_start_got_worse_pct?.toFixed(0)}% got even later.`} />
        <Row label="Delay added start to finish" value={`${h.median_change_min > 0 ? '+' : ''}${h.median_change_min?.toFixed(1)} min`} note={`Typical trip. ${h.all_got_worse_pct?.toFixed(0)}% of all trips lose 2+ minutes along the way.`} />
        <Row label="Break at the end of the line" value={h.median_layover_min != null ? `${h.median_layover_min} min` : '–'} note="Scheduled layover before the same bus starts its next trip: the main slack for absorbing delay." />
        <Row label="Late bus → late next trip" value={h.next_late_after_late_pct != null ? `${h.next_late_after_late_pct.toFixed(0)}%` : '–'} note={`When a bus finished 10+ min late, its next trip started late this often (vs ${h.next_late_after_on_time_pct?.toFixed(0)}% after an on-time finish).`} />
        {h.left_early_pct >= 5 && <Row label="Leaves its first stop early" value={`${h.left_early_pct.toFixed(0)}%`} note="Trips departing more than a minute ahead of schedule." />}
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------- timetable
function TimetableCard({ r, data }: { r: Route; data: Data }) {
  const dayKeys = ['weekday', 'saturday', 'sunday'] as const
  const [day, setDay] = useState<(typeof dayKeys)[number]>('weekday')
  const dirs = r.directions.map((d: any) => d.dir)
  const [dir, setDir] = useState<number>(dirs[0] ?? 0)
  useEffect(() => { setDir(dirs[0] ?? 0) }, [r.key]) // eslint-disable-line react-hooks/exhaustive-deps
  const times = r.timetable.filter((t: any) => t.days === day && t.dir === dir)
  const byHour = new Map<number, any[]>()
  for (const t of times) {
    const h = Number(t.t.slice(0, 2)) % 24
    if (!byHour.has(h)) byHour.set(h, [])
    byHour.get(h)!.push(t)
  }
  const variantOf = (hs: string) => hs.split(' ')[0]
  // Most common variant first, so only the less common ones get highlighted.
  const counts = new Map<string, number>()
  for (const t of times) counts.set(variantOf(t.headsign), (counts.get(variantOf(t.headsign)) ?? 0) + 1)
  const variants = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([v]) => v)
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><CalendarClock className="size-4" />Timetable for the day</CardTitle>
        <CardDescription>
          Scheduled departures from the first stop, as seen in the most recent normal week ({data.timetable_days.map((d) => fmtDate(d)).join(', ')}).
          Timetable last changed <b className="text-foreground">{r.timetable_issued ? fmtDate(r.timetable_issued, { month: 'long', day: 'numeric', year: 'numeric' }) : 'unknown'}</b> (issue date on NJ Transit's timetable).
        </CardDescription>
        <CardAction className="flex flex-wrap justify-end gap-2">
          <Tabs value={day} onValueChange={(v) => setDay(v as any)}>
            <TabsList>{dayKeys.map((d) => <TabsTrigger key={d} value={d} className="capitalize">{d}</TabsTrigger>)}</TabsList>
          </Tabs>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <ToggleGroup type="single" variant="outline" size="sm" value={String(dir)} onValueChange={(v) => v && setDir(Number(v))} aria-label="Direction">
          {r.directions.map((d: any) => <ToggleGroupItem key={d.dir} value={String(d.dir)}>To {titleCase(d.towards)}</ToggleGroupItem>)}
        </ToggleGroup>
        {variants.length > 1 && <div className="flex flex-wrap gap-1.5 text-xs text-muted-foreground">Variants: {variants.map((v) => <Badge key={v as string} variant="outline">{v as string}</Badge>)}</div>}
        {times.length === 0 ? <p className="text-sm text-muted-foreground">No departures seen for this day and direction.</p> : (
          <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2 xl:grid-cols-3">
            {[...byHour.entries()].sort((a, b) => a[0] - b[0]).map(([h, list]) => (
              <div key={h} className="flex items-baseline gap-3 border-b py-1">
                <div className="w-12 shrink-0 text-xs font-medium text-muted-foreground">{hourLong(h)}</div>
                <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-sm tabular-nums">
                  {list.map((t) => (
                    <span key={t.t} title={titleCase(t.headsign)} className={cn(variants.length > 1 && variantOf(t.headsign) !== variants[0] && 'font-semibold text-[var(--accent)]')}>
                      {t.t.slice(3, 5) === '00' ? `${(Number(t.t.slice(0, 2)) % 12) || 12}:00` : `${(Number(t.t.slice(0, 2)) % 12) || 12}:${t.t.slice(3, 5)}`}
                      {variants.length > 1 && variantOf(t.headsign) !== variants[0] && <sup className="ml-0.5">{variantOf(t.headsign)}</sup>}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
        <p className="text-xs text-muted-foreground">{times.length} departures. Times past midnight belong to the previous service day. Highlighted times are the less common variant.</p>
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------- fares by zone
function FareCard({ r, data }: { r: Route; data: Data }) {
  const fr = r.fares
  const interstate = fr.table?.includes('interstate')
  const price = (zones: number, table: 'intrastate' | 'interstate') => data.fare_tables[table].zones.find((z: any) => z.zones === zones)
  const full = fr.end_to_end_zones
  // Fare calculator: zones travelled = both end zones and every zone in between.
  const [from, setFrom] = useState<number>(fr.zones[0]?.zone ?? 1)
  const [to, setTo] = useState<number>(fr.zones.at(-1)?.zone ?? 1)
  const zoneOf = (n: number) => fr.zones.find((z: any) => z.zone === n)
  const isNY = (n: number) => /new york/i.test(zoneOf(n)?.area ?? '')
  const travelled = Math.abs(to - from) + 1
  const calcTable: 'intrastate' | 'interstate' = isNY(from) || isNY(to) ? 'interstate' : 'intrastate'
  const calc = price(travelled, calcTable)
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Ticket className="size-4" />Fares by zone</CardTitle>
        <CardDescription>
          NJ Transit fares effective {fmtDate(data.fare_effective, { month: 'long', day: 'numeric', year: 'numeric' })}. Your fare is the number of zones you travel through; each zone line crossed adds one.
          {interstate && ' Trips to or from New York use the interstate prices.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="flex min-w-0 flex-col gap-2">
          {fr.zones.map((z: any) => (
            <div key={z.zone} className="flex gap-3 rounded-md border p-3">
              <div className="grid size-9 shrink-0 place-items-center rounded-md bg-primary text-sm font-semibold text-primary-foreground">{z.zone}</div>
              <div className="min-w-0">
                <div className="font-medium">Zone {z.zone} · {z.area}</div>
                <div className="text-sm break-words text-muted-foreground">{z.stops.join(' · ')}</div>
              </div>
            </div>
          ))}
          {fr.boundaries?.length > 0 && <p className="text-xs text-muted-foreground">Zone lines: {fr.boundaries.join('; ')}.</p>}
          {fr.caveat && <p className="text-xs text-muted-foreground">Note: {fr.caveat}</p>}
        </div>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-3 rounded-md bg-muted p-4">
            <div className="text-sm font-medium">Fare calculator</div>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 text-xs text-muted-foreground">Start zone
                <Select value={String(from)} onValueChange={(v) => setFrom(Number(v))}>
                  <SelectTrigger className="w-full bg-background"><SelectValue /></SelectTrigger>
                  <SelectContent>{fr.zones.map((z: any) => <SelectItem key={z.zone} value={String(z.zone)}>Zone {z.zone} · {z.area}</SelectItem>)}</SelectContent>
                </Select>
              </label>
              <label className="flex flex-col gap-1 text-xs text-muted-foreground">End zone
                <Select value={String(to)} onValueChange={(v) => setTo(Number(v))}>
                  <SelectTrigger className="w-full bg-background"><SelectValue /></SelectTrigger>
                  <SelectContent>{fr.zones.map((z: any) => <SelectItem key={z.zone} value={String(z.zone)}>Zone {z.zone} · {z.area}</SelectItem>)}</SelectContent>
                </Select>
              </label>
            </div>
            <div className="text-xs text-muted-foreground">
              {travelled} zone{travelled > 1 ? 's' : ''} travelled · {calcTable === 'interstate' ? 'to/from New York (interstate)' : 'within New Jersey (intrastate)'}
            </div>
            {calc ? (
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-md bg-background p-3">
                  <div className="text-xs text-muted-foreground">One way</div>
                  <div className="text-2xl font-semibold">{money(calc.adult)}</div>
                  <div className="text-xs text-muted-foreground">Child/senior {money(calc.reduced)}</div>
                </div>
                <div className="rounded-md bg-background p-3">
                  <div className="text-xs text-muted-foreground">Round trip (2 one-way tickets)</div>
                  <div className="text-2xl font-semibold">{money(calc.adult * 2)}</div>
                  <div className="text-xs text-muted-foreground">Child/senior {money(calc.reduced * 2)}</div>
                </div>
              </div>
            ) : <p className="text-xs text-muted-foreground">No published fare for this combination.</p>}
            <p className="text-[11px] text-muted-foreground">
              NJ Transit has no round-trip discount at these distances, so a round trip is two one-way fares.{calc?.monthly ? ` A ${travelled}-zone monthly pass is ${money(calc.monthly)}.` : ''}
            </p>
          </div>
          <Table>
            <TableHeader><TableRow><TableHead>Zones</TableHead><TableHead className="text-right">Within NJ</TableHead>{interstate && <TableHead className="text-right">To/from NY</TableHead>}<TableHead className="text-right">Child/senior (NJ)</TableHead></TableRow></TableHeader>
            <TableBody>
              {Array.from({ length: full }, (_, i) => i + 1).map((n) => (
                <TableRow key={n}>
                  <TableCell>{n}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(price(n, 'intrastate').adult)}</TableCell>
                  {interstate && <TableCell className="text-right tabular-nums">{n >= 2 ? money(price(n, 'interstate').adult) : '–'}</TableCell>}
                  <TableCell className="text-right tabular-nums">{money(price(n, 'intrastate').reduced)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {fr.example_fares?.length > 0 && (
            <div className="text-sm">
              <div className="mb-1 font-medium">Common trips</div>
              <ul className="space-y-0.5 text-muted-foreground">
                {fr.example_fares.map((e: any) => <li key={e.trip}>{e.trip}: <b className="text-foreground">{money(price(e.zones, e.table).adult)}</b> ({e.zones} zones)</li>)}
              </ul>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Sources: NJ Transit <a className="underline" href={data.fare_sources.intrastate_chart} target="_blank" rel="noreferrer">intrastate</a> and{' '}
            <a className="underline" href={data.fare_sources.interstate_chart} target="_blank" rel="noreferrer">interstate</a> fare charts; zones from the route {r.route} timetable (issued {fmtDate(fr.timetable_issued, { month: 'short', day: 'numeric', year: 'numeric' })}). A one-zone transfer is $0.85.
          </p>
        </div>
      </CardContent>
    </Card>
  )
}
