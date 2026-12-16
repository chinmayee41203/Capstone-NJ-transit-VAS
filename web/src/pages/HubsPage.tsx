import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Info } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, LabelList, ReferenceLine, XAxis, YAxis } from 'recharts'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { HubMode, useHubMode, type HubPreset } from '@/components/hubs/HubMode'
import { StoryCards, type Story } from '@/components/routes/StoryCards'
import { buildHubQuestions, HUB_KEYS, scrollToTarget } from '@/lib/questions'
import { HubsMap } from '@/components/hubs/HubsMap'
import { GateVsEnd, HeightsControl, WeekendSlack, useSlackArrivedLate, type DistRow, type GridRow, type JchRow } from '@/components/hubs/HubExtras'

type SummaryRow = {
  hub: string; period: 'AM' | 'PM'; late_all: number; carried_all: number; late_before: number; carried_before: number
  late_after: number; carried_after: number; first_stop_mi_before: number; change_pts: number
  late_after_weekday: number; carried_after_weekday: number; late_after_weekend: number; carried_after_weekend: number
}
type WindowRow = { hub: string; period: 'AM' | 'PM'; time_window: string; late_trips: number; carried_pct: number; terminal_seen_pct: number; first_stop_median_mi: number }
type HubsData = {
  built: string; data_from: string; data_to: string; hubs: string[]; summary: SummaryRow[]; windows: WindowRow[]
  dist_bins: string[]; dist: DistRow[]; grid: GridRow[]; jch: { box: number[]; rows: JchRow[] }
}

// First stop the feed showed before / after the Nov 19 change (observed in the data).
const FIRST_STOPS: Record<string, [string, string]> = {
  'Port Authority': ['Marginal Rd N at Pleasant Ave / Blvd East, Weehawken: about 8 miles out in the evening rush, across the Lincoln Tunnel', 'Port Authority Bus Terminal'],
  'Journal Square': ['JFK Blvd at Van Winkle Ave (about 0.3 miles)', 'Journal Square Transportation Center'],
  Hoboken: ['Washington St at 1st St (about 0.3 miles)', 'Hoboken Terminal'],
  'Newark Penn': ["Raymond Blvd 170' W of McCarter Hwy (about 0.3 miles)", 'Bus Lanes (Raymond Blvd side), Newark Penn'],
  Secaucus: ['Seaview Dr Extension at New County Rd (about 0.4 miles)', 'Secaucus Junction Bus Plaza'],
}

const MIN_TRIPS = 50 // fewer late trips than this: too few to read

function reading(pct: number | null, n: number) {
  if (pct == null || n < MIN_TRIPS) return { label: 'too few trips', variant: 'outline' as const }
  if (pct > 52.5) return { label: 'carried', variant: 'default' as const }
  if (pct >= 47.5) return { label: 'about half', variant: 'secondary' as const }
  return { label: 'built up', variant: 'outline' as const }
}

const chartConfig = {
  before: { label: 'Before Nov 19 (first visible stop)', color: 'var(--nodata)' },
  after: { label: 'From Nov 20 (at the terminal)', color: 'var(--accent)' },
} satisfies ChartConfig

// "Why before and after?": opens on hover or keyboard focus, and on click (for touch screens).
function FeedChangeInfo({ hubs }: { hubs: string[] }) {
  const [open, setOpen] = useState(false)
  return (
    <HoverCard open={open} onOpenChange={setOpen} openDelay={100} closeDelay={150}>
      <HoverCardTrigger asChild>
        <Button variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <Info /> Why before and after?
        </Button>
      </HoverCardTrigger>
      <HoverCardContent align="start" className="w-[min(92vw,42rem)] text-sm">
        <div className="font-medium">NJ Transit changed its data on Nov 19</div>
        <p className="mt-1 text-muted-foreground">
          The live feed lists each trip's upcoming stops; a stop disappears once the bus passes it, which is how arrival times are known.
          Until <b className="text-foreground">Nov 18</b> the list left out each trip's <b className="text-foreground">first stop</b>, the gate inside the terminal, so lateness was checked at the next stop down the road.
          From <b className="text-foreground">Nov 20</b> the terminal stop is included for about 99% of trips, so lateness is checked <b className="text-foreground">at the gate</b>. Nov 19 was the changeover day.
          At the four New Jersey hubs the old "first stop" was a few blocks away; at Port Authority it was across the Lincoln Tunnel.
        </p>
        <Table className="mt-2 text-xs">
          <TableHeader>
            <TableRow><TableHead>Hub</TableHead><TableHead>First stop seen before Nov 19</TableHead><TableHead>From Nov 20</TableHead></TableRow>
          </TableHeader>
          <TableBody>
            {hubs.map((h) => (
              <TableRow key={h}>
                <TableCell className="font-medium">{h}</TableCell>
                <TableCell className="whitespace-normal">{FIRST_STOPS[h]?.[0]}</TableCell>
                <TableCell className="whitespace-normal">{FIRST_STOPS[h]?.[1]}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </HoverCardContent>
    </HoverCard>
  )
}

// Headline numbers, all from the terminal-measured ("after") window.
function hubFacts(data: HubsData) {
  const get = (h: string, p: 'AM' | 'PM') => data.summary.find((s) => s.hub === h && s.period === p)
  const ok = (r?: SummaryRow) => r && r.late_after >= MIN_TRIPS
  const am = data.hubs.map((h) => get(h, 'AM')).filter(ok) as SummaryRow[]
  const njPm = data.hubs.filter((h) => h !== 'Port Authority').map((h) => get(h, 'PM')).filter(ok) as SummaryRow[]
  const pabt = get('Port Authority', 'PM')
  const pabtAm = get('Port Authority', 'AM')
  const range = (rows: SummaryRow[]) => {
    const v = rows.map((r) => r.carried_after)
    return `${Math.round(Math.min(...v))}–${Math.round(Math.max(...v))}%`
  }
  const closest = njPm.length ? njPm.reduce((a, b) => (Math.abs(a.carried_after - 50) < Math.abs(b.carried_after - 50) ? a : b)).hub : null
  const pabtReading = pabt ? reading(pabt.carried_after, pabt.late_after).label : null
  return { am, njPm, pabt, pabtAm, range, closest, pabtReading }
}

const PABT_SHARE: Record<string, string> = { carried: 'most', 'about half': 'about half', 'built up': 'fewer than half' }

// The answer to the page's question, computed from the terminal-measured ("after") numbers.
function ShortAnswer({ data, fmtD }: { data: HubsData; fmtD: (s: string) => string }) {
  const { am, njPm, pabt, pabtAm, range, closest, pabtReading } = hubFacts(data)
  const pabtShare = PABT_SHARE[pabtReading ?? ''] ?? 'about half'
  return (
    <Card className="gap-3 border-primary/30">
      <CardHeader>
        <CardDescription className="text-xs font-medium uppercase tracking-wide">Answer</CardDescription>
        <CardTitle className="text-lg leading-snug">
          Mostly <span className="underline decoration-[var(--accent)] decoration-2 underline-offset-4">built up on the road</span>.
          {pabtReading === 'built up'
            ? <> Even at Port Authority in the evening rush, fewer than half of late buses are already late leaving the gate.</>
            : <> Port Authority in the evening rush is the exception: there, {pabtShare} of late buses are already late leaving the gate.</>}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 text-sm text-muted-foreground">
        <ul className="list-disc space-y-1.5 pl-5">
          {am.length > 0 && <li><b className="text-foreground">Morning rush, all five hubs: built up.</b> Only {range(am)} of late buses were already late when they left. Buses leave about on time and fall behind on the way.</li>}
          {njPm.length > 0 && <li><b className="text-foreground">Evening rush, New Jersey hubs</b> (Journal Square, Hoboken, Newark Penn, Secaucus): <b className="text-foreground">built up too</b>, {range(njPm)}.{closest && <> {closest} comes closest to half.</>}</li>}
          {pabt && <li><b className="text-foreground">Evening rush, Port Authority: {Math.round(pabt.carried_after)}%</b> ({pabt.late_after.toLocaleString()} late trips). {pabtShare[0].toUpperCase() + pabtShare.slice(1)} of late buses are already late at the gate; the rest lose their time after leaving (helix, Lincoln Tunnel, New Jersey streets).
            {' '}It splits by day: <b className="text-foreground">weekdays {Math.round(pabt.carried_after_weekday)}%</b> ({reading(pabt.carried_after_weekday, pabt.late_after_weekday).label}), <b className="text-foreground">weekends {Math.round(pabt.carried_after_weekend)}%</b> ({reading(pabt.carried_after_weekend, pabt.late_after_weekend).label}).</li>}
          {pabtAm && pabtAm.late_after_weekend >= MIN_TRIPS && <li><b className="text-foreground">Weekends are different at Port Authority:</b> even in the morning rush, {Math.round(pabtAm.carried_after_weekend)}% of late weekend buses were late leaving, against {Math.round(pabtAm.carried_after_weekday)}% on weekdays. Tested below: weekend layovers are not shorter, but inbound buses arrive later and use them up more often. That explains part of the gap, not all of it.</li>}
          {pabt && <li><b className="text-foreground">Why older numbers said "carried":</b> before Nov 19 lateness could only be checked across the Lincoln Tunnel, which made Port Authority evening look {Math.round(pabt.carried_before)}% carried. Tunnel delay was being counted as "late leaving".</li>}
        </ul>
        <p className="text-xs">
          Measured at each terminal's own stop, {fmtD('2026-11-20')}–{fmtD(data.data_to)}, every day of the week.
        </p>
      </CardContent>
    </Card>
  )
}

function useHubs() {
  const [data, setData] = useState<HubsData | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    fetch('./data/hubs.json').then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))).then(setData).catch((e) => setError(e.message))
  }, [])
  return { data, error }
}

function useSlackData() {
  const [slack, setSlack] = useState<any>(null)
  useEffect(() => { fetch('./data/hub_slack.json').then((r) => (r.ok ? r.json() : null)).then(setSlack).catch(() => {}) }, [])
  return slack
}

export default function HubsPage() {
  const { data, error } = useHubs()
  const { data: hubMode } = useHubMode()
  const slack = useSlackData()
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'plan' ? 'plan' : 'carried'
  const pHub = params.get('hub') ?? ''
  const preset: HubPreset | undefined = HUB_KEYS[pHub] ? {
    hub: pHub, dir: params.get('dir') === 'arrive' ? 'arrive' : 'leave',
    days: params.get('days') === 'weekend' ? 'weekend' : 'weekday', hour: Number(params.get('hour') ?? 17),
  } : undefined
  const [qHub, setQHub] = useState(HUB_KEYS[pHub] ? pHub : 'pabt')
  const questions = useMemo(() => (hubMode && data ? buildHubQuestions(hubMode, data, slack, qHub) : []), [hubMode, data, slack, qHub])
  const qHubs = useMemo(() => Object.entries(HUB_KEYS).map(([key, label]) => ({ key, label })), [])
  const setTab = (v: string) => { const p = new URLSearchParams(params); p.set('tab', v); setParams(p, { replace: true }) }
  const showQuestion = (s: Story) => {
    setParams(new URLSearchParams(s.hash))
    scrollToTarget(s.target)
  }
  const [period, setPeriod] = useState<'PM' | 'AM'>('PM')
  const arrivedLate = useSlackArrivedLate(period)
  const rows = useMemo(() => (data ? data.hubs.map((h) => data.summary.find((s) => s.hub === h && s.period === period)!).filter(Boolean) : []), [data, period])
  const chartData = rows.map((r) => ({ hub: r.hub, before: r.carried_before, after: r.carried_after }))

  if (error) return <Alert variant="destructive"><AlertTitle>Couldn't load the hub results</AlertTitle><AlertDescription>{error}. Run scripts/carried_by_window.py.</AlertDescription></Alert>
  if (!data) return <div className="flex flex-col gap-4"><Skeleton className="h-8 w-1/2" /><Skeleton className="h-40" /><Skeleton className="h-96" /></div>

  const fmtD = (s: string) => new Date(`${s}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  const facts = hubFacts(data)
  const windows = data.windows.filter((w) => w.period === period)
  const windowNames = [...new Set(windows.map((w) => w.time_window))].sort()

  return (
    <Tabs value={tab} onValueChange={setTab} className="gap-5">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        {hubMode ? <HubsMap summary={data.summary} hub={qHub} onHub={setQHub} hubRoutes={hubMode.routes} /> : <Skeleton className="h-[480px]" />}
        <div className="flex flex-col gap-4">
          <div>
          <h2 className="text-xl font-semibold tracking-tight">Hubs: is lateness carried out of the terminal, or built up on the road?</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            For rush-hour buses that start at one of five hubs and finish late, were they already late when they left, or did they leave about on time and fall behind on the road?
            Data: NJ Transit's live bus feed, {fmtD(data.data_from)}–{fmtD(data.data_to)} 2026.
          </p>
          </div>
          <ShortAnswer data={data} fmtD={fmtD} />
        </div>
      </div>
      <StoryCards stories={questions} onShow={showQuestion} hubs={qHubs} hub={qHub} onHubChange={setQHub} pickLabel="Questions about hub"
        hint="Four questions for the hub you pick, each answered from the data. “Show me” opens the view behind it." />
      <TabsList className="h-auto max-w-full flex-wrap">
        <TabsTrigger value="carried">Late from the terminal, or on the road?</TabsTrigger>
        <TabsTrigger value="plan">Plan my trip</TabsTrigger>
      </TabsList>
      <TabsContent value="plan" id="hub-plan" className="scroll-mt-20"><HubMode key={preset ? `${preset.hub}-${preset.dir}-${preset.days}-${preset.hour}` : 'default'} preset={preset} /></TabsContent>
      <TabsContent value="carried">
    <div className="flex flex-col gap-5">

      <div className="grid gap-3 md:grid-cols-3">
        <Card className="gap-2">
          <CardHeader><CardTitle className="text-sm">Which buses count</CardTitle></CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            A bus counts as <b className="text-foreground">leaving a hub</b> when its trip <b className="text-foreground">starts</b> there (its first stop is within 300 m of the terminal). Buses that only pass through don't count.
          </CardContent>
        </Card>
        <Card className="gap-2">
          <CardHeader><CardTitle className="text-sm">Rush hours</CardTitle></CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Scheduled departure <b className="text-foreground">6–9 AM</b> (morning) or <b className="text-foreground">4–7 PM</b> (evening), every day of the week.
          </CardContent>
        </Card>
        <Card className="gap-2">
          <CardHeader><CardTitle className="text-sm">Carried or built up</CardTitle></CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Of trips that <b className="text-foreground">end more than 5 min late</b>, the share already more than 5 min late at the first stop we can see.
            Above half: <b className="text-foreground">carried</b>. Below half: <b className="text-foreground">built up</b>.
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <span>Results are shown <b className="text-foreground">before</b> and <b className="text-foreground">after</b> Nov 19, when NJ Transit changed its data.</span>
        <FeedChangeInfo hubs={data.hubs} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Carried share at each hub, before and after the change</CardTitle>
          <CardDescription>Share of late trips that were already more than 5 minutes late at the first stop. The line marks 50%.</CardDescription>
          <CardAction>
            <ToggleGroup type="single" variant="outline" size="sm" value={period} onValueChange={(v) => v && setPeriod(v as 'AM' | 'PM')} aria-label="Rush period">
              <ToggleGroupItem value="PM">Evening rush</ToggleGroupItem>
              <ToggleGroupItem value="AM">Morning rush</ToggleGroupItem>
            </ToggleGroup>
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <ChartContainer config={chartConfig} className="aspect-auto h-[340px] w-full">
            <BarChart data={chartData} layout="vertical" margin={{ left: 8, right: 48, top: 8, bottom: 8 }} barGap={2} barCategoryGap="22%">
              <CartesianGrid horizontal={false} />
              <XAxis type="number" domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(v) => `${v}%`} tickLine={false} axisLine={false} />
              <YAxis type="category" dataKey="hub" width={110} tickLine={false} axisLine={false} />
              <ReferenceLine x={50} stroke="var(--foreground)" strokeOpacity={0.5} label={{ value: '50%', position: 'top', fontSize: 11, fill: 'var(--muted-foreground)' }} />
              <ChartTooltip cursor={{ fill: 'var(--muted)', opacity: 0.4 }} content={<ChartTooltipContent formatter={(v, name) => (
                <div className="flex w-full items-center justify-between gap-4">
                  <span className="text-muted-foreground">{chartConfig[name as keyof typeof chartConfig]?.label}</span>
                  <span className="font-mono font-medium tabular-nums">{Number(v).toFixed(1)}%</span>
                </div>)} />} />
              <ChartLegend content={<ChartLegendContent />} />
              <Bar dataKey="before" fill="var(--color-before)" radius={[0, 4, 4, 0]}>
                <LabelList dataKey="before" position="right" formatter={(v: unknown) => `${Math.round(Number(v))}%`} className="fill-muted-foreground text-[11px]" />
              </Bar>
              <Bar dataKey="after" fill="var(--color-after)" radius={[0, 4, 4, 0]}>
                <LabelList dataKey="after" position="right" formatter={(v: unknown) => `${Math.round(Number(v))}%`} className="fill-foreground text-[11px] font-medium" />
              </Bar>
            </BarChart>
          </ChartContainer>

          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Hub</TableHead>
                  <TableHead className="text-right">Before Nov 19</TableHead>
                  <TableHead className="text-right">From Nov 20</TableHead>
                  <TableHead className="text-right">Weekdays</TableHead>
                  <TableHead className="text-right">Weekends</TableHead>
                  <TableHead className="text-right">Change</TableHead>
                  <TableHead>Reading now</TableHead>
                  <TableHead className="text-right">First visible stop before</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => {
                  const before = reading(r.carried_before, r.late_before), after = reading(r.carried_after, r.late_after)
                  return (
                    <TableRow key={r.hub}>
                      <TableCell className="font-medium">{r.hub}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.carried_before.toFixed(1)}% <span className="text-muted-foreground">({r.late_before.toLocaleString()})</span> <Badge variant={before.variant} className="ml-1">{before.label}</Badge></TableCell>
                      <TableCell className="text-right tabular-nums">{r.carried_after.toFixed(1)}% <span className="text-muted-foreground">({r.late_after.toLocaleString()})</span></TableCell>
                      <TableCell className="text-right tabular-nums">{r.carried_after_weekday?.toFixed(1) ?? '–'}% <span className="text-muted-foreground">({r.late_after_weekday?.toLocaleString()})</span></TableCell>
                      <TableCell className="text-right tabular-nums">{r.late_after_weekend >= MIN_TRIPS ? <>{r.carried_after_weekend.toFixed(1)}%</> : <span className="text-muted-foreground">too few</span>} <span className="text-muted-foreground">({r.late_after_weekend?.toLocaleString()})</span></TableCell>
                      <TableCell className="text-right tabular-nums">{r.change_pts > 0 ? '+' : ''}{r.change_pts.toFixed(1)}</TableCell>
                      <TableCell><Badge variant={after.variant}>{after.label}</Badge></TableCell>
                      <TableCell className="text-right tabular-nums">{r.first_stop_mi_before.toFixed(2)} mi</TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
          <p className="text-xs text-muted-foreground">Numbers in brackets are late trips. Weekdays and weekends are both from Nov 20. "About half" means 47.5–52.5%; fewer than {MIN_TRIPS} late trips are marked "too few".</p>
        </CardContent>
      </Card>

      {data.dist && <div id="gate-vs-end" className="scroll-mt-20"><GateVsEnd key={pHub || 'pabt'} initialHub={HUB_KEYS[pHub]} hubs={data.hubs} bins={data.dist_bins} dist={data.dist} grid={data.grid} period={period} /></div>}
      <div id="weekend-slack" className="scroll-mt-20"><WeekendSlack period={period} fmtD={fmtD} /></div>
      {data.jch && <HeightsControl rows={data.jch.rows} pabtArrivedLate={arrivedLate} period={period} />}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Week by week</CardTitle>
            <CardDescription>{period === 'PM' ? 'Evening' : 'Morning'} rush. Carried share (late trips), and how often the terminal stop was visible.</CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Hub</TableHead>
                  {windowNames.map((w) => <TableHead key={w} className="text-right whitespace-normal">{w.replace(/^\d /, '')}</TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.hubs.map((h) => (
                  <TableRow key={h}>
                    <TableCell className="font-medium">{h}</TableCell>
                    {windowNames.map((wn) => {
                      const w = windows.find((x) => x.hub === h && x.time_window === wn)
                      return (
                        <TableCell key={wn} className="text-right tabular-nums">
                          {w ? <>{w.carried_pct.toFixed(0)}% <span className="text-muted-foreground">({w.late_trips})</span><div className="text-[11px] text-muted-foreground">terminal seen {w.terminal_seen_pct.toFixed(0)}%</div></> : '–'}
                        </TableCell>
                      )
                    })}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>What this says</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm text-muted-foreground">
            <ul className="list-disc space-y-2 pl-5">
              <li><b className="text-foreground">Mornings are built up everywhere</b>, before and after: buses leave about on time and fall behind on the road.</li>
              <li><b className="text-foreground">Evenings at the New Jersey hubs are built up too</b> ({facts.range(facts.njPm)} after the change).{facts.closest && <> {facts.closest} is the closest to half.</>}</li>
              {facts.pabt && <li><b className="text-foreground">Port Authority evening is the only reading that changes</b>: {Math.round(facts.pabt.carried_before)}% measured across the tunnel, {Math.round(facts.pabt.carried_after)}% measured at the gate. It's still the highest of the five in the evening, by far less than it first seemed.</li>}
              <li><b className="text-foreground">Terminals reset lateness; open road doesn't.</b> A bus that comes into Jersey City Heights late leaves it late almost every time. A bus that reaches Port Authority late usually leaves on time on its next trip.</li>
            </ul>
            <p className="font-medium text-foreground">Cautions</p>
            <ul className="list-disc space-y-2 pl-5">
              <li>The "after" window is {fmtD('2026-11-20')}–{fmtD(data.data_to)}: about three and a half weeks, including Thanksgiving week. These are short-term patterns, not seasonal ones.</li>
              <li>Arrival times are the feed's last prediction before a stop drops out. A GPS check found them about 20–30 s early, 92–97% within 2 minutes. Times at the gate itself are less precise: there GPS puts Port Authority's evening carried share a few points lower still.</li>
              <li>Secaucus has few rush-hour trips; read it as indicative only.</li>
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
      </TabsContent>
    </Tabs>
  )
}
