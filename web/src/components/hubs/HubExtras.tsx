import { useEffect, useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, ReferenceLine, XAxis, YAxis } from 'recharts'
import { Badge } from '@/components/ui/badge'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'

// Three views that follow the carried/built-up answer on the Hubs page:
//   GateVsEnd     the delay distribution at the gate and at the end of the trip (scripts/carried_by_window.py)
//   WeekendSlack  why weekends differ at Port Authority: the bus's previous trip (scripts/weekend_slack.py)
//   HeightsControl Jersey City Heights, a busy stretch with no terminal, as a control (scripts/carried_by_window.py)

type Period = 'AM' | 'PM'
export type DistRow = { hub: string; period: Period; weekend: boolean; stop_at: 'gate' | 'end'; bin: number; n: number }
export type GridRow = { hub: string; period: Period; weekend: boolean; late_gate: boolean; late_end: boolean; n: number }
export type JchRow = {
  period: Period; weekend: boolean; trips: number; routes: number; median_inside_mi: number
  median_late_entering_min: number; median_late_leaving_min: number; late_entering: number
  still_late_leaving_pct: number; late_leaving: number; carried_in_pct: number
}
type SlackDay = {
  period: Period; days: 'weekday' | 'weekend'; turns: number; median_layover_min: number; median_inbound_late_min: number
  no_slack_pct: number; late_at_gate_pct: number; arrived_late: number; arrived_late_left_late_pct: number; late_trips: number; carried_pct: number
}
type SlackFrom = { period: Period; days: 'weekday' | 'weekend'; bus_from: string; runs: number; late_trips: number; carried_pct: number; share_of_runs_pct: number }
type SlackBy = { period: Period; days: 'weekday' | 'weekend'; slack: string; turns: number; late_trips: number; carried_pct: number }
type SlackData = {
  data_from: string; data_to: string; coverage: SlackFrom[]; by_day: SlackDay[]; by_slack: SlackBy[]
  standardised: { period: Period; weekday: number; weekend: number; weekend_with_weekday_slack: number }[]
}

const pct = (v: number | null | undefined) => (v == null ? '–' : `${Math.round(v)}%`)
const rushName = (p: Period) => (p === 'PM' ? 'evening rush (4–7 PM)' : 'morning rush (6–9 AM)')

const gateEndConfig = {
  gate: { label: 'Leaving the hub (first stop)', color: 'var(--nodata)' },
  end: { label: 'End of the trip', color: 'var(--accent)' },
} satisfies ChartConfig

// ---------------------------------------------------------------- first stop vs end of trip
export function GateVsEnd({ hubs, bins, dist, grid, period, initialHub }: { hubs: string[]; bins: string[]; dist: DistRow[]; grid: GridRow[]; period: Period; initialHub?: string }) {
  const [hub, setHub] = useState(initialHub ?? 'Port Authority')
  const [days, setDays] = useState<'weekday' | 'weekend'>('weekday')
  const weekend = days === 'weekend'

  const { chart, total } = useMemo(() => {
    const rows = dist.filter((d) => d.hub === hub && d.period === period && d.weekend === weekend)
    const tot = (at: string) => rows.filter((r) => r.stop_at === at).reduce((s, r) => s + r.n, 0)
    const tg = tot('gate'), te = tot('end')
    const chart = bins.map((label, i) => ({
      bin: label,
      gate: (100 * (rows.find((r) => r.stop_at === 'gate' && r.bin === i)?.n ?? 0)) / (tg || 1),
      end: (100 * (rows.find((r) => r.stop_at === 'end' && r.bin === i)?.n ?? 0)) / (te || 1),
    }))
    return { chart, total: tg }
  }, [dist, bins, hub, period, weekend])

  const cell = (lg: boolean, le: boolean) => grid.find((g) => g.hub === hub && g.period === period && g.weekend === weekend && g.late_gate === lg && g.late_end === le)?.n ?? 0
  const ll = cell(true, true), ol = cell(false, true), lo = cell(true, false), oo = cell(false, false)
  const n = ll + ol + lo + oo
  const lateEnd = ll + ol, lateGate = ll + lo
  const share = lateEnd ? (100 * ll) / lateEnd : null

  return (
    <Card>
      <CardHeader>
        <CardTitle>Leaving the hub vs the end of the trip</CardTitle>
        <CardDescription>
          How late each bus was at its first stop (the gate) and at the end of its trip. {rushName(period)[0].toUpperCase() + rushName(period).slice(1)}, from Nov 20.
          If lateness is <b className="text-foreground">built up</b>, the grey bars sit near zero and the blue bars spread to the right.
        </CardDescription>
        <CardAction className="flex flex-wrap justify-end gap-2">
          <ToggleGroup type="single" variant="outline" size="sm" value={days} onValueChange={(v) => v && setDays(v as typeof days)} aria-label="Days">
            <ToggleGroupItem value="weekday">Weekdays</ToggleGroupItem>
            <ToggleGroupItem value="weekend">Weekends</ToggleGroupItem>
          </ToggleGroup>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <ToggleGroup type="single" variant="outline" size="sm" value={hub} onValueChange={(v) => v && setHub(v)} aria-label="Hub" className="flex-wrap justify-start">
          {hubs.map((h) => <ToggleGroupItem key={h} value={h}>{h}</ToggleGroupItem>)}
        </ToggleGroup>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div>
            <ChartContainer config={gateEndConfig} className="aspect-auto h-[260px] w-full">
              <BarChart data={chart} margin={{ left: 0, right: 8, top: 16, bottom: 16 }} barGap={1} barCategoryGap="18%">
                <CartesianGrid vertical={false} />
                <XAxis dataKey="bin" tickLine={false} axisLine={false} fontSize={11} label={{ value: 'minutes late', position: 'insideBottom', offset: -10, fontSize: 11, fill: 'var(--muted-foreground)' }} />
                <YAxis tickFormatter={(v) => `${v}%`} tickLine={false} axisLine={false} width={40} fontSize={11} />
                <ReferenceLine x="5–10" stroke="var(--foreground)" strokeOpacity={0.35} strokeDasharray="3 3" label={{ value: 'late (5+ min) →', position: 'top', fontSize: 11, fill: 'var(--muted-foreground)' }} />
                <ChartTooltip cursor={{ fill: 'var(--muted)', opacity: 0.4 }} content={<ChartTooltipContent formatter={(v, name) => (
                  <div className="flex w-full items-center justify-between gap-4">
                    <span className="text-muted-foreground">{gateEndConfig[name as keyof typeof gateEndConfig]?.label}</span>
                    <span className="font-mono font-medium tabular-nums">{Number(v).toFixed(1)}%</span>
                  </div>)} />} />
                <ChartLegend content={<ChartLegendContent />} />
                <Bar dataKey="gate" fill="var(--color-gate)" radius={[3, 3, 0, 0]} />
                <Bar dataKey="end" fill="var(--color-end)" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ChartContainer>
            <p className="text-xs text-muted-foreground">Share of {total.toLocaleString()} trips in each delay band. "Early" means more than a minute ahead of schedule.</p>
          </div>
          <div className="flex flex-col gap-2 text-sm">
            <div className="font-medium">Every trip, sorted two ways</div>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow><TableHead></TableHead><TableHead className="text-right">On time at the end</TableHead><TableHead className="text-right">Late at the end</TableHead></TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow><TableCell className="font-medium">Left on time</TableCell><TableCell className="text-right tabular-nums">{oo.toLocaleString()}</TableCell><TableCell className="text-right tabular-nums font-medium">{ol.toLocaleString()} <span className="text-muted-foreground">built up</span></TableCell></TableRow>
                  <TableRow><TableCell className="font-medium">Left late</TableCell><TableCell className="text-right tabular-nums">{lo.toLocaleString()} <span className="text-muted-foreground">caught up</span></TableCell><TableCell className="text-right tabular-nums font-medium">{ll.toLocaleString()} <span className="text-muted-foreground">carried</span></TableCell></TableRow>
                </TableBody>
              </Table>
            </div>
            <p className="text-muted-foreground">
              Of {n.toLocaleString()} trips, {pct(n ? (100 * lateGate) / n : null)} left more than 5 min late and {pct(n ? (100 * lateEnd) / n : null)} ended more than 5 min late.
              Of the late finishers, <b className="text-foreground">{pct(share)} were already late leaving</b> (the carried share).
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------- why weekends differ (Port Authority)
export function WeekendSlack({ period, fmtD }: { period: Period; fmtD: (s: string) => string }) {
  const [data, setData] = useState<SlackData | null>(null)
  useEffect(() => { fetch('./data/hub_slack.json').then((r) => (r.ok ? r.json() : null)).then(setData).catch(() => setData(null)) }, [])
  if (!data) return null
  const day = (d: 'weekday' | 'weekend') => data.by_day.find((r) => r.period === period && r.days === d)
  const wd = day('weekday'), we = day('weekend')
  const std = data.standardised.find((s) => s.period === period)
  const from = (d: 'weekday' | 'weekend') => data.coverage.filter((r) => r.period === period && r.days === d)
  const turnShare = (d: 'weekday' | 'weekend') => from(d).find((r) => r.bus_from.startsWith('just arrived'))?.share_of_runs_pct
  const fresh = from('weekday').find((r) => r.bus_from.startsWith('first trip'))
  if (!wd || !we || !std) return null
  const closed = std.weekend - std.weekday > 0 ? (100 * (std.weekend - std.weekend_with_weekday_slack)) / (std.weekend - std.weekday) : 0

  return (
    <Card>
      <CardHeader>
        <CardTitle>Why weekends are different at Port Authority</CardTitle>
        <CardDescription>
          Each departure is paired with the trip the same bus ran just before it (same block, same day). {rushName(period)[0].toUpperCase() + rushName(period).slice(1)}, {fmtD(data.data_from)}–{fmtD(data.data_to)}, Thanksgiving left out.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow><TableHead>Bus that just arrived on an inbound trip</TableHead><TableHead className="text-right">Weekdays</TableHead><TableHead className="text-right">Weekends</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              <TableRow><TableCell>Departures that use such a bus</TableCell><TableCell className="text-right tabular-nums">{pct(turnShare('weekday'))}</TableCell><TableCell className="text-right tabular-nums">{pct(turnShare('weekend'))}</TableCell></TableRow>
              <TableRow><TableCell>Scheduled time between arriving and leaving (median)</TableCell><TableCell className="text-right tabular-nums">{wd.median_layover_min} min</TableCell><TableCell className="text-right tabular-nums">{we.median_layover_min} min</TableCell></TableRow>
              <TableRow><TableCell>How late the inbound trip arrived (median)</TableCell><TableCell className="text-right tabular-nums">{wd.median_inbound_late_min} min</TableCell><TableCell className="text-right tabular-nums">{we.median_inbound_late_min} min</TableCell></TableRow>
              <TableRow><TableCell>Arrived after its next trip was due to leave</TableCell><TableCell className="text-right tabular-nums">{pct(wd.no_slack_pct)}</TableCell><TableCell className="text-right tabular-nums">{pct(we.no_slack_pct)}</TableCell></TableRow>
              <TableRow><TableCell>Arrived 5+ min late, then left 5+ min late</TableCell><TableCell className="text-right tabular-nums">{pct(wd.arrived_late_left_late_pct)}</TableCell><TableCell className="text-right tabular-nums">{pct(we.arrived_late_left_late_pct)}</TableCell></TableRow>
              <TableRow><TableCell className="font-medium">Carried share</TableCell><TableCell className="text-right tabular-nums font-medium">{pct(wd.carried_pct)}</TableCell><TableCell className="text-right tabular-nums font-medium">{pct(we.carried_pct)}</TableCell></TableRow>
            </TableBody>
          </Table>
        </div>
        <div className="flex flex-col gap-2 text-sm text-muted-foreground">
          <Badge variant="secondary" className="w-fit">Partly supported</Badge>
          <ul className="list-disc space-y-1.5 pl-5">
            <li><b className="text-foreground">The schedule isn't tighter on weekends:</b> the time between arriving and leaving again is about the same ({wd.median_layover_min} vs {we.median_layover_min} min).</li>
            <li><b className="text-foreground">The inbound bus is later</b>, so it uses up that time more often ({pct(wd.no_slack_pct)} vs {pct(we.no_slack_pct)} of turns).</li>
            <li>Giving weekend turns the weekday mix of slack would bring the weekend share from {pct(std.weekend)} to {pct(std.weekend_with_weekday_slack)}: that explains <b className="text-foreground">about {Math.round(closed / 10) * 10}% of the gap</b> with weekdays ({pct(std.weekday)}). The rest is still unexplained.</li>
            {period === 'PM' && fresh && <li>On weekday evenings {pct(fresh.share_of_runs_pct)} of departures are a bus's first trip of the day, and even those leave late {pct(fresh.carried_pct)} of the time when the trip ends late: getting into the terminal is slow too.</li>}
          </ul>
        </div>
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------- control: Jersey City Heights
export function HeightsControl({ rows, pabtArrivedLate, period }: { rows: JchRow[]; pabtArrivedLate: { weekday?: number; weekend?: number }; period: Period }) {
  const r = (weekend: boolean) => rows.find((x) => x.period === period && x.weekend === weekend)
  const wd = r(false), we = r(true)
  if (!wd || !we) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>A control: Jersey City Heights, where there is no terminal</CardTitle>
        <CardDescription>
          {wd.routes} routes cross the Heights without stopping to lay over (Kennedy Blvd to the Palisades, Hoboken Ave to Union City). A bus that enters late has no chance to reset, so this shows what "carried" looks like.
          {' '}{rushName(period)[0].toUpperCase() + rushName(period).slice(1)}, from Nov 20.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow><TableHead>Arrived 5+ min late, then left 5+ min late</TableHead><TableHead className="text-right">Weekdays</TableHead><TableHead className="text-right">Weekends</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              <TableRow><TableCell className="font-medium">Jersey City Heights (passing through)</TableCell><TableCell className="text-right tabular-nums font-medium">{pct(wd.still_late_leaving_pct)} <span className="text-muted-foreground">({wd.late_entering.toLocaleString()})</span></TableCell><TableCell className="text-right tabular-nums font-medium">{pct(we.still_late_leaving_pct)} <span className="text-muted-foreground">({we.late_entering.toLocaleString()})</span></TableCell></TableRow>
              <TableRow><TableCell className="font-medium">Port Authority (arriving, then the bus's next trip out)</TableCell><TableCell className="text-right tabular-nums">{pct(pabtArrivedLate.weekday)}</TableCell><TableCell className="text-right tabular-nums">{pct(pabtArrivedLate.weekend)}</TableCell></TableRow>
              <TableRow><TableCell>Heights: of buses leaving it late, already late coming in</TableCell><TableCell className="text-right tabular-nums">{pct(wd.carried_in_pct)}</TableCell><TableCell className="text-right tabular-nums">{pct(we.carried_in_pct)}</TableCell></TableRow>
              <TableRow><TableCell>Heights: typical delay coming in → going out</TableCell><TableCell className="text-right tabular-nums">{wd.median_late_entering_min} → {wd.median_late_leaving_min} min</TableCell><TableCell className="text-right tabular-nums">{we.median_late_entering_min} → {we.median_late_leaving_min} min</TableCell></TableRow>
            </TableBody>
          </Table>
        </div>
        <div className="flex flex-col gap-2 text-sm text-muted-foreground">
          <p>Numbers in brackets are buses that came in late. The typical bus spends {wd.median_inside_mi.toFixed(1)} miles in the Heights.</p>
          <p><b className="text-foreground">Without a terminal, lateness is carried almost every time.</b> At Port Authority a late bus usually leaves on time on its next trip, because the layover absorbs the delay. Weekends are the exception, when the layover absorbs less of it.</p>
        </div>
      </CardContent>
    </Card>
  )
}

export function useSlackArrivedLate(period: Period) {
  const [v, setV] = useState<{ weekday?: number; weekend?: number }>({})
  useEffect(() => {
    fetch('./data/hub_slack.json').then((r) => (r.ok ? r.json() : null)).then((d: SlackData | null) => {
      if (!d) return
      const g = (days: string) => d.by_day.find((x) => x.period === period && x.days === days)?.arrived_late_left_late_pct
      setV({ weekday: g('weekday'), weekend: g('weekend') })
    }).catch(() => {})
  }, [period])
  return v
}
