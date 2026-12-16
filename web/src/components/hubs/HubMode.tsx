import { useEffect, useMemo, useState } from 'react'
import { ArrowDownToLine, ArrowUpFromLine, Clock, ShieldCheck, Timer } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, XAxis, YAxis } from 'recharts'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'

// Hub mode: pick your hub, direction, days and time, and get two decisions — when to be at the stop
// (leaving) and how much buffer to leave (arriving). Data: web/public/data/hub_mode.json (scripts/build_hub_mode.py).

export type Dir = 'leave' | 'arrive'
export type Days = 'weekday' | 'weekend'
type Period = 'AM' | 'PM' | 'Other'
type RouteRow = { route: string; name: string; days: Days; period: Period; n: number; p10: number; p50: number; p90: number; on_time: number; early: number }
type HubModeData = {
  built: string; data_from: string; data_to: string; gate_from: string; holidays_left_out: string[]
  hubs: { key: string; name: string }[]
  bins: { lo: number; hi: number }
  hist: Record<string, Record<Dir, Record<Days, number[][]>>>
  carried: Record<string, Partial<Record<Days, Partial<Record<Period, { late: number; carried: number | null }>>>>>
  profile: Record<string, Partial<Record<Dir, Partial<Record<Days, Partial<Record<Period, [number, number, number, number][]>>>>>>>
  routes: Record<string, Partial<Record<Dir, RouteRow[]>>>
}

const MY_ROUTES = new Set(['87', '119', '126', '85', '88', '2']) // the routes on the Independent Analysis page
const MIN_N = 30 // fewer buses than this in the chosen hour: widen to the hours either side

const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`
const periodOf = (h: number): Period => (h >= 6 && h <= 8 ? 'AM' : h >= 16 && h <= 18 ? 'PM' : 'Other')
const periodName: Record<Period, string> = { AM: 'morning rush (6–9 AM)', PM: 'evening rush (4–7 PM)', Other: 'outside the rush hours' }
const lateBy = (m: number) => { const v = Math.round(m); return v === 0 ? 'on time' : v < 0 ? `${-v} min early` : `${v} min late` }

export function useHubMode() {
  const [data, setData] = useState<HubModeData | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    fetch('./data/hub_mode.json').then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))).then(setData).catch((e) => setError(e.message))
  }, [])
  return { data, error }
}

// Statistics from a minute histogram: bin b holds delays in [lo + b, lo + b + 1) minutes.
export function stats(h: number[], lo: number) {
  const n = h.reduce((a, b) => a + b, 0)
  const q = (p: number) => {
    const target = p * n
    let cum = 0
    for (let b = 0; b < h.length; b++) {
      if (h[b] && cum + h[b] >= target) return lo + b + (target - cum) / h[b]
      cum += h[b]
    }
    return lo + h.length
  }
  const share = (from: number, to: number) => {
    let s = 0
    for (let m = from; m <= to; m++) s += h[m - lo] ?? 0
    return n ? (100 * s) / n : 0
  }
  return {
    n, p05: q(0.05), p50: q(0.5), p90: q(0.9), p95: q(0.95),
    onTime: share(-1, 4), early: share(lo, -2), late10: share(10, lo + h.length - 1),
  }
}
export const sumHours = (rows: number[][], hours: number[]) => rows[0].map((_, b) => hours.reduce((a, h) => a + (rows[h]?.[b] ?? 0), 0))

const hourConfig = {
  p50: { label: 'Typical (half of buses)', color: 'var(--accent)' },
  p90: { label: '9 in 10 buses within', color: 'var(--seq-0)' },
} satisfies ChartConfig
const profileConfig = {
  AM: { label: 'Morning rush', color: 'var(--accent)' },
  PM: { label: 'Evening rush', color: 'var(--cancel)' },
  Other: { label: 'Rest of the day', color: 'var(--nodata)' },
} satisfies ChartConfig

function Decision({ icon, title, value, children }: { icon: React.ReactNode; title: string; value: string; children: React.ReactNode }) {
  return (
    <Card className="gap-1.5">
      <CardHeader>
        <CardDescription className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide">{icon}{title}</CardDescription>
        <CardTitle className="text-2xl tabular-nums">{value}</CardTitle>
      </CardHeader>
      <CardContent className="text-sm text-muted-foreground">{children}</CardContent>
    </Card>
  )
}

export type HubPreset = { hub: string; dir: Dir; days: Days; hour: number }

export function HubMode({ preset }: { preset?: HubPreset }) {
  const { data, error } = useHubMode()
  const [hub, setHub] = useState(preset?.hub ?? 'jsq')
  const [dir, setDir] = useState<Dir>(preset?.dir ?? 'leave')
  const [days, setDays] = useState<Days>(preset?.days ?? 'weekday')
  const [hour, setHour] = useState(preset?.hour ?? 17)
  const [metric, setMetric] = useState<'p50' | 'p90'>('p50')
  const [allRoutes, setAllRoutes] = useState(false)

  const rows = data?.hist[hub]?.[dir]?.[days]
  const lo = data?.bins.lo ?? -10

  // Per-hour numbers for the strip chart and the hour picker.
  const byHour = useMemo(() => {
    if (!rows) return []
    return rows.map((h, hr) => ({ hour: hr, ...stats(h, lo) })).filter((x) => x.n >= 5)
  }, [rows, lo])

  // Keep the chosen hour on an hour that has buses.
  useEffect(() => {
    if (byHour.length && !byHour.some((x) => x.hour === hour)) {
      const near = [...byHour].sort((a, b) => Math.abs(a.hour - hour) - Math.abs(b.hour - hour))[0]
      setHour(near.hour)
    }
  }, [byHour, hour])

  const pick = useMemo(() => {
    if (!rows) return null
    let hours = [hour]
    let s = stats(rows[hour] ?? [], lo)
    if (s.n < MIN_N) { hours = [hour - 1, hour, hour + 1].filter((h) => h >= 0 && h < 24); s = stats(sumHours(rows, hours), lo) }
    return { ...s, widened: hours.length > 1 }
  }, [rows, hour, lo])

  if (error) return <Alert variant="destructive"><AlertTitle>Couldn't load Hub mode</AlertTitle><AlertDescription>{error}. Run scripts/build_hub_mode.py.</AlertDescription></Alert>
  if (!data || !rows || !pick) return <div className="flex flex-col gap-4"><Skeleton className="h-10 w-2/3" /><Skeleton className="h-36" /><Skeleton className="h-72" /></div>

  const hubName = data.hubs.find((h) => h.key === hub)?.name ?? hub
  const period = periodOf(hour)
  const enough = pick.n >= MIN_N
  const carried = dir === 'leave' && period !== 'Other' ? data.carried[hub]?.[days]?.[period] : undefined
  const fmtD = (s: string) => new Date(`${s}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

  // Profile: delay by distance from the hub, one line per time of day.
  const prof = data.profile[hub]?.[dir]?.[days] ?? {}
  const miles = [...new Set(Object.values(prof).flatMap((pts) => (pts ?? []).map((p) => p[0])))].sort((a, b) => a - b)
  const profRows = miles.map((mi) => {
    const row: Record<string, number | null> = { mi }
    for (const p of ['AM', 'PM', 'Other'] as Period[]) {
      const pt = prof[p]?.find((x) => x[0] === mi)
      row[p] = pt ? (metric === 'p50' ? pt[2] : pt[3]) : null
    }
    return row
  })

  const routeRows = (data.routes[hub]?.[dir] ?? []).filter((r) => r.days === days && r.period === period).sort((a, b) => b.p90 - a.p90)
  const shownRoutes = allRoutes ? routeRows : routeRows.slice(0, 10)

  const beEarly = Math.max(0, Math.ceil(-pick.p05))
  const buffer = Math.max(0, Math.ceil(pick.p90))
  const buffer95 = Math.max(0, Math.ceil(pick.p95))

  return (
    <div className="flex flex-col gap-5">
      <div className="max-w-4xl">
        <h2 className="text-xl font-semibold tracking-tight">Plan my trip: when to be at the stop, and how much buffer to leave</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Pick your hub, whether you're leaving from it or arriving at it, and when. The numbers come from every bus NJ Transit's live feed recorded at that hub, {fmtD(data.data_from)}–{fmtD(data.data_to)} 2026.
        </p>
      </div>

      <Card className="gap-3 py-4">
        <CardContent className="flex flex-col gap-3">
          <ToggleGroup type="single" variant="outline" size="sm" value={hub} onValueChange={(v) => v && setHub(v)} aria-label="Hub" className="flex-wrap">
            {data.hubs.map((h) => <ToggleGroupItem key={h.key} value={h.key}>{h.name}</ToggleGroupItem>)}
          </ToggleGroup>
          <div className="flex flex-wrap items-center gap-3">
            <ToggleGroup type="single" variant="outline" size="sm" value={dir} onValueChange={(v) => v && setDir(v as Dir)} aria-label="Direction">
              <ToggleGroupItem value="leave"><ArrowUpFromLine /> Leaving from</ToggleGroupItem>
              <ToggleGroupItem value="arrive"><ArrowDownToLine /> Arriving at</ToggleGroupItem>
            </ToggleGroup>
            <ToggleGroup type="single" variant="outline" size="sm" value={days} onValueChange={(v) => v && setDays(v as Days)} aria-label="Days">
              <ToggleGroupItem value="weekday">Weekdays</ToggleGroupItem>
              <ToggleGroupItem value="weekend">Weekends</ToggleGroupItem>
            </ToggleGroup>
            <div className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">Scheduled {dir === 'leave' ? 'to leave' : 'to arrive'}</span>
              <Select value={String(hour)} onValueChange={(v) => setHour(Number(v))}>
                <SelectTrigger size="sm" className="w-40" aria-label="Scheduled hour"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {byHour.map((x) => <SelectItem key={x.hour} value={String(x.hour)}>{hourLabel(x.hour)} – {hourLabel((x.hour + 1) % 24)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {!enough && (
        <Alert><AlertTitle>Too few buses to say</AlertTitle><AlertDescription>Only {pick.n} buses were recorded {dir === 'leave' ? 'leaving' : 'arriving at'} {hubName} around {hourLabel(hour)} on {days}s. Try another hour or weekdays.</AlertDescription></Alert>
      )}

      {enough && dir === 'leave' && (
        <div className="grid gap-3 md:grid-cols-3">
          <Decision icon={<Clock className="size-3.5" />} title="Be at the stop by" value={beEarly === 0 ? 'The scheduled time' : `${beEarly} min early`}>
            {beEarly === 0
              ? <>Fewer than 1 in 20 buses left {hubName} ahead of schedule.</>
              : <>{Math.round(pick.early)}% of buses left more than a minute <b className="text-foreground">ahead of schedule</b>. Arriving {beEarly} min before the timetable time catches 19 in 20.</>}
          </Decision>
          <Decision icon={<Timer className="size-3.5" />} title="Expect it to leave" value={lateBy(pick.p50)}>
            That's the typical bus. 1 in 10 left more than <b className="text-foreground">{Math.max(0, Math.round(pick.p90))} min late</b>, and {Math.round(pick.late10)}% more than 10 min late.
          </Decision>
          <Decision icon={<ShieldCheck className="size-3.5" />} title="Left on time" value={`${Math.round(pick.onTime)}%`}>
            Between 1 min early and 5 min late, out of {pick.n.toLocaleString()} buses{pick.widened ? ` (${hourLabel(hour - 1 < 0 ? 0 : hour - 1)}–${hourLabel(Math.min(hour + 2, 23))}, too few in one hour)` : ''}.
          </Decision>
        </div>
      )}

      {enough && dir === 'arrive' && (
        <div className="grid gap-3 md:grid-cols-3">
          <Decision icon={<ShieldCheck className="size-3.5" />} title="Leave a buffer of" value={`${buffer} min`}>
            9 in 10 buses reached {hubName} within {buffer} min of the timetable. For something you can't miss (a train, an interview), plan on <b className="text-foreground">{buffer95} min</b>.
          </Decision>
          <Decision icon={<Timer className="size-3.5" />} title="Typical arrival" value={lateBy(pick.p50)}>
            Half of buses arrived later than this. {Math.round(pick.late10)}% were more than 10 min late.
          </Decision>
          <Decision icon={<Clock className="size-3.5" />} title="Arrived on time" value={`${Math.round(pick.onTime)}%`}>
            Between 1 min early and 5 min late, out of {pick.n.toLocaleString()} buses{pick.widened ? ' (the hours either side included, too few in one hour)' : ''}.
          </Decision>
        </div>
      )}

      {enough && carried && carried.late >= 30 && carried.carried != null && (
        <p className="-mt-1 text-sm text-muted-foreground">
          Of buses <b className="text-foreground">starting at {hubName}</b> in the {periodName[period]} on {days}s that ended more than 5 min late, <b className="text-foreground">{Math.round(carried.carried)}%</b> were already late at the gate
          ({carried.late.toLocaleString()} late trips). {carried.carried > 52.5 ? 'Most of the delay comes out of the terminal.' : carried.carried >= 47.5 ? 'About half comes out of the terminal, half from the road.' : 'Most of the delay builds up on the road.'}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Through the day</CardTitle>
            <CardDescription>
              {dir === 'leave' ? 'Delay leaving' : 'Delay arriving at'} {hubName}, by scheduled hour, {days}s. Click a bar to choose that hour.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {byHour.some((x) => x.n >= MIN_N) ? (
            <ChartContainer config={hourConfig} className="aspect-auto h-[260px] w-full">
              <BarChart data={byHour.filter((x) => x.n >= MIN_N).map((x) => ({ hour: x.hour, p50: +x.p50.toFixed(1), p90: +x.p90.toFixed(1) }))} margin={{ left: -14, right: 4 }} barGap={1}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="hour" tickFormatter={(h) => hourLabel(Number(h)).replace(' ', '')} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={14} />
                <YAxis tickFormatter={(v) => `${v}m`} tickLine={false} axisLine={false} width={44} />
                <ChartTooltip cursor={{ fill: 'var(--muted)', opacity: 0.4 }} content={<ChartTooltipContent labelFormatter={(_, p) => hourLabel(Number(p?.[0]?.payload?.hour))}
                  formatter={(v, name) => (
                    <div className="flex w-full items-center justify-between gap-4">
                      <span className="text-muted-foreground">{hourConfig[name as keyof typeof hourConfig]?.label}</span>
                      <span className="font-mono font-medium tabular-nums">{lateBy(Number(v))}</span>
                    </div>)} />} />
                <ChartLegend content={<ChartLegendContent />} />
                {(['p50', 'p90'] as const).map((k) => (
                  <Bar key={k} dataKey={k} fill={`var(--color-${k})`} radius={[3, 3, 0, 0]} className="cursor-pointer"
                    onClick={(d: { payload?: { hour: number } }) => d.payload && setHour(d.payload.hour)}>
                    {byHour.filter((x) => x.n >= MIN_N).map((x) => <Cell key={x.hour} fillOpacity={x.hour === hour ? 1 : 0.45} />)}
                  </Bar>
                ))}
              </BarChart>
            </ChartContainer>
            ) : <p className="text-sm text-muted-foreground">No single hour has {MIN_N} or more buses here; the numbers above combine neighbouring hours.</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{dir === 'leave' ? 'After leaving' : 'On the way in'}</CardTitle>
            <CardDescription>
              {dir === 'leave'
                ? `How late buses are at each distance after leaving ${hubName}: find how far your stop is.`
                : `How late buses are at each distance before reaching ${hubName}; the hub is on the right.`} {days === 'weekday' ? 'Weekdays' : 'Weekends'}.
            </CardDescription>
            <CardAction>
              <ToggleGroup type="single" variant="outline" size="sm" value={metric} onValueChange={(v) => v && setMetric(v as 'p50' | 'p90')} aria-label="Measure">
                <ToggleGroupItem value="p50">Typical</ToggleGroupItem>
                <ToggleGroupItem value="p90">9 in 10</ToggleGroupItem>
              </ToggleGroup>
            </CardAction>
          </CardHeader>
          <CardContent>
            {profRows.length > 1 ? (
              <ChartContainer config={profileConfig} className="aspect-auto h-[260px] w-full">
                <LineChart data={profRows} margin={{ left: -14, right: 12 }}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="mi" type="number" domain={[0, 'dataMax']} reversed={dir === 'arrive'} tickFormatter={(v) => `${v} mi`} tickLine={false} axisLine={false} />
                  <YAxis tickFormatter={(v) => `${v}m`} tickLine={false} axisLine={false} width={44} />
                  <ChartTooltip content={<ChartTooltipContent labelFormatter={(_, p) => `${p?.[0]?.payload?.mi}–${Number(p?.[0]?.payload?.mi) + 0.5} miles ${dir === 'leave' ? 'after' : 'before'} the hub`}
                    formatter={(v, name) => (
                      <div className="flex w-full items-center justify-between gap-4">
                        <span className="text-muted-foreground">{profileConfig[name as keyof typeof profileConfig]?.label}</span>
                        <span className="font-mono font-medium tabular-nums">{lateBy(Number(v))}</span>
                      </div>)} />} />
                  <ChartLegend content={<ChartLegendContent />} />
                  {(['AM', 'PM', 'Other'] as const).map((p) => (
                    <Line key={p} dataKey={p} type="monotone" stroke={`var(--color-${p})`} strokeWidth={p === period ? 3 : 1.5} dot={false} connectNulls />
                  ))}
                </LineChart>
              </ChartContainer>
            ) : <p className="text-sm text-muted-foreground">Not enough buses to draw this.</p>}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Route by route</CardTitle>
          <CardDescription>
            Buses {dir === 'leave' ? 'leaving' : 'arriving at'} {hubName}, {days}s, {periodName[period]}. Worst 9-in-10 first. <Badge variant="secondary" className="ml-1">mine</Badge> marks the routes on the Independent Analysis page.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {routeRows.length ? (
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Route</TableHead>
                    <TableHead className="text-right">Buses</TableHead>
                    <TableHead className="text-right">Typical</TableHead>
                    <TableHead className="text-right">9 in 10 within</TableHead>
                    <TableHead className="text-right">On time</TableHead>
                    <TableHead className="text-right">{dir === 'leave' ? 'Left early' : 'Arrived early'}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shownRoutes.map((r) => (
                    <TableRow key={r.route}>
                      <TableCell className="whitespace-normal">
                        <span className="font-medium">{r.route}</span> <span className="text-muted-foreground">{r.name}</span>
                        {MY_ROUTES.has(r.route) && <Badge variant="secondary" className="ml-2">mine</Badge>}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{r.n.toLocaleString()}</TableCell>
                      <TableCell className="text-right tabular-nums">{lateBy(r.p50)}</TableCell>
                      <TableCell className="text-right tabular-nums">{lateBy(Math.max(0, r.p90))}</TableCell>
                      <TableCell className="text-right tabular-nums">{Math.round(r.on_time)}%</TableCell>
                      <TableCell className="text-right tabular-nums">{Math.round(r.early)}%</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : <p className="text-sm text-muted-foreground">No route has 20 or more buses here at this time.</p>}
          {routeRows.length > 10 && (
            <Button variant="ghost" size="sm" className="self-start" onClick={() => setAllRoutes(!allRoutes)}>
              {allRoutes ? 'Show the worst 10' : `Show all ${routeRows.length} routes`}
            </Button>
          )}
        </CardContent>
      </Card>

      <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer select-none">How these numbers are measured</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li><b>Hub</b> = every stop within 300 m of the terminal. Buses that pass through count as well as buses that start or end there.</li>
          <li><b>Leaving</b> is measured at the first hub stop the bus serves. Buses that start at the hub are measured at the gate, from {fmtD(data.gate_from)} only, because NJ Transit's feed didn't list the gate before Nov 19. Gate times are less precise than stops on the road.</li>
          <li><b>Arriving</b> is measured at the last hub stop (the terminal itself, for buses that end there). NJ Transit drops the whole trip at its final stop, so those arrivals come from the trip's last prediction; it behaves exactly like a normal stop (the trip disappears 5–6 min after it).</li>
          <li>Hours are the <b>scheduled</b> time at that stop. Thanksgiving ({data.holidays_left_out.map(fmtD).join(', ')}) ran a holiday schedule and is left out. On time = 1 min early to 5 min late.</li>
        </ul>
      </details>
    </div>
  )
}
