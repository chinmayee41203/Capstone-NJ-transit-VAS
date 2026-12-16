import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ArrowRight, Check, CircleHelp, MessageSquareText, SendHorizontal, Trash2 } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ReferenceArea, XAxis, YAxis } from 'recharts'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useCubeStore } from '@/hooks/useCubeStore'
import { useHubMode } from '@/components/hubs/HubMode'
import { answer, parse, SUGGESTIONS, type Answer, type Ctx } from '@/lib/ask'

type Turn = { id: number; q: string; a: Answer | null }

// The conversation is kept while this tab is open (sessionStorage: survives reloads and moving between
// pages), and for 30 minutes after the last question even if the tab is closed (localStorage).
// Only the questions are stored; answers are worked out again from the data when the page opens.
const KEY = 'njt-ask-history'
const KEEP_MS = 30 * 60 * 1000
function loadHistory(): string[] {
  try {
    const tab = sessionStorage.getItem(KEY)
    if (tab) return JSON.parse(tab)
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (saved && Date.now() - saved.at < KEEP_MS) return saved.qs
    localStorage.removeItem(KEY)
  } catch { /* storage blocked or corrupt: start empty */ }
  return []
}
function saveHistory(qs: string[]) {
  try {
    if (!qs.length) { sessionStorage.removeItem(KEY); localStorage.removeItem(KEY); return }
    sessionStorage.setItem(KEY, JSON.stringify(qs))
    localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), qs }))
  } catch { /* storage full or blocked: history just isn't kept */ }
}

function useJSON(url: string) {
  const [data, setData] = useState<any>(null)
  useEffect(() => { fetch(url).then((r) => (r.ok ? r.json() : null)).then(setData).catch(() => setData(null)) }, [url])
  return data
}

const chartConfig = { value: { label: 'Value', color: 'var(--accent)' } } satisfies ChartConfig

function AnswerChart({ chart }: { chart: NonNullable<Answer['chart']> }) {
  const tick = (v: number) => (chart.unit === '%' ? `${v}%` : chart.unit === 'min' ? `${v} min` : `${v}`)
  const tip = <ChartTooltipContent hideIndicator labelFormatter={(_, p) => p?.[0]?.payload?.label} formatter={(v) => <span className="font-mono tabular-nums">{chart.unit === 'trips' ? `${v} trips` : tick(Number(v))}</span>} />
  const anyHi = chart.data.some((d) => d.hi)
  return (
    <div className="flex flex-col gap-1">
      <ChartContainer config={chartConfig} className="aspect-auto h-44 w-full">
        {chart.xUnit ? (
          <LineChart data={chart.data} margin={{ left: 0, right: 8, top: 4 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="x" type="number" domain={['dataMin', 'dataMax']} tickLine={false} axisLine={false} fontSize={11} tickFormatter={(v) => `${Number(v).toFixed(1)} ${chart.xUnit}`} />
            <YAxis tickLine={false} axisLine={false} width={52} fontSize={11} tickFormatter={tick} domain={[(min: number) => Math.min(0, Math.floor(min)), 'auto']} />
            {chart.band && <ReferenceArea x1={chart.band[0]} x2={chart.band[1]} y1={Math.min(0, ...chart.data.map((d) => d.value))} y2={Math.max(...chart.data.map((d) => d.value))} fill="var(--accent)" fillOpacity={0.12} ifOverflow="extendDomain" />}
            <ChartTooltip content={tip} />
            <Line dataKey="value" type="linear" stroke="var(--accent)" strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} />
          </LineChart>
        ) : (
          <BarChart data={chart.data} margin={{ left: 0, right: 4, top: 4 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="label" tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={14} fontSize={11} />
            <YAxis tickLine={false} axisLine={false} width={52} fontSize={11} tickFormatter={tick} allowDecimals={false} />
            <ChartTooltip cursor={{ fill: 'var(--muted)', opacity: 0.4 }} content={tip} />
            <Bar dataKey="value" radius={[3, 3, 0, 0]}>
              {chart.data.map((d, i) => <Cell key={i} fill={!anyHi || d.hi ? 'var(--accent)' : 'var(--nodata)'} />)}
            </Bar>
          </BarChart>
        )}
      </ChartContainer>
      <p className="text-xs text-muted-foreground">{chart.caption}</p>
    </div>
  )
}

function AnswerCard({ a, onAsk }: { a: Answer; onAsk: (q: string) => void }) {
  return (
    <Card className="gap-3">
      <CardHeader>
        <CardDescription className="flex flex-wrap items-center gap-1.5 text-xs">
          {a.kind === 'cant' ? <Badge variant="outline">I don’t know from this data</Badge> : a.kind === 'help' ? <Badge variant="outline">Help</Badge> : <Badge variant="secondary">From the data</Badge>}
          {a.understood.length > 0 && <span>I read this as:</span>}
          {a.understood.map((u) => <Badge key={u} variant="outline" className="font-normal">{u}</Badge>)}
        </CardDescription>
        <CardTitle className="text-base">{a.title}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <p className="text-foreground">{a.lead}</p>
        {a.points && a.points.length > 0 && (
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            {a.points.map((p) => <li key={p}>{p}</li>)}
          </ul>
        )}
        {a.findOut && (
          <div className="rounded-md border border-dashed p-3">
            <div className="mb-1 font-medium">Here is how I would find out</div>
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">{a.findOut.map((p) => <li key={p}>{p}</li>)}</ul>
          </div>
        )}
        {a.kind === 'help' && (
          <div className="flex flex-wrap gap-1.5">
            {SUGGESTIONS.slice(0, 6).map((s) => <Button key={s} variant="outline" size="sm" className="h-auto py-1 text-left whitespace-normal" onClick={() => onAsk(s)}>{s}</Button>)}
          </div>
        )}
        {a.chart && <AnswerChart chart={a.chart} />}
        {a.table && (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow>{a.table.head.map((h, i) => <TableHead key={i} className={i ? 'text-right' : ''}>{h}</TableHead>)}</TableRow></TableHeader>
              <TableBody>
                {a.table.rows.map((r, i) => (
                  <TableRow key={i}>{r.map((c, j) => <TableCell key={j} className={j ? 'text-right tabular-nums' : 'max-w-md whitespace-normal'}>{c}</TableCell>)}</TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {a.method.length > 0 && (
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer select-none">How this was worked out</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5">{a.method.map((m) => <li key={m}>{m}</li>)}</ul>
          </details>
        )}
      </CardContent>
      {a.link && (
        <CardFooter>
          <Button asChild size="sm" variant="outline"><Link to={a.link.to}>{a.link.label}<ArrowRight /></Link></Button>
        </CardFooter>
      )}
    </Card>
  )
}

export default function AskPage() {
  const { store, error } = useCubeStore()
  const { data: hubMode } = useHubMode()
  const hubs = useJSON('./data/hubs.json')
  const personal = useJSON('./data/personal.json')
  const slack = useJSON('./data/hub_slack.json')
  const ctx: Ctx | null = useMemo(() => (store ? { S: store, hubMode, hubs, personal, slack } : null), [store, hubMode, hubs, personal, slack])

  const [params, setParams] = useSearchParams()
  const [turns, setTurns] = useState<Turn[]>(() => loadHistory().map((q, i) => ({ id: i + 1, q, a: null })))
  const [text, setText] = useState('')
  const nextId = useRef(turns.length + 1)
  const qList = turns.map((t) => t.q).join('\u0000')
  useEffect(() => { saveHistory(qList ? qList.split('\u0000') : []) }, [qList])
  const endRef = useRef<HTMLDivElement>(null)

  const ask = (q: string) => {
    const clean = q.trim()
    if (!clean) return
    setTurns((t) => [...t, { id: nextId.current++, q: clean, a: null }])
    setText('')
  }

  // Answer queued questions once the data is in (the first question can arrive before it loads).
  useEffect(() => {
    if (!ctx || !turns.some((t) => !t.a)) return
    setTurns((ts) => ts.map((t) => {
      if (t.a) return t
      try { return { ...t, a: answer(parse(t.q, ctx.S), ctx) } } catch (e) {
        return { ...t, a: { kind: 'cant', title: 'Something went wrong', lead: `I couldn’t work that one out (${(e as Error).message}). Try rewording it.`, understood: [], method: [] } }
      }
    }))
  }, [ctx, turns])

  // A question from the header search box arrives as ?q=
  useEffect(() => {
    const q = params.get('q')
    if (q) { ask(q); setParams({}, { replace: true }) }
  }, [params]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (turns.length) endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [turns])

  if (error) return <Alert variant="destructive"><AlertTitle>Couldn't load the data</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>

  const asked = new Set(turns.map((t) => t.q))
  const more = (
    <ul className="flex flex-col gap-1">
      {SUGGESTIONS.map((s) => (
        <li key={s}>
          <button type="button" onClick={() => ask(s)}
            className={`flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted ${asked.has(s) ? 'text-muted-foreground' : ''}`}>
            {asked.has(s) ? <Check className="mt-0.5 size-3.5 shrink-0" /> : <ArrowRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />}
            <span>{s}</span>
          </button>
        </li>
      ))}
    </ul>
  )

  return (
    <div className={`mx-auto flex flex-col gap-5 ${turns.length ? 'max-w-6xl' : 'max-w-4xl'}`}>
      <div className="max-w-4xl">
        <h2 className="flex items-center gap-2 text-xl font-semibold tracking-tight"><MessageSquareText className="size-5" />Ask the data</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Type a question about NJ Transit buses: a route, a hub or a stop, and a day or time if it matters. The answer is worked out in your browser from
          the recorded data (Nov 5–Dec 13 2026). There's no AI model: fixed rules read the question, so every answer shows how it was read and how the number was found,
          and when the data can't answer, it says so.
        </p>
      </div>

      {turns.length === 0 && (
        <div className="flex flex-col gap-2">
          <div className="text-sm font-medium">Try one of these</div>
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS.map((s) => <Button key={s} variant="outline" size="sm" className="h-auto py-1.5 whitespace-normal" onClick={() => ask(s)}>{s}</Button>)}
          </div>
        </div>
      )}

      <div className={turns.length ? 'grid gap-5 lg:grid-cols-[minmax(0,1fr)_17rem]' : ''}>
        <div className="flex min-w-0 flex-col gap-5">
          <div className="flex flex-col gap-4" aria-live="polite">
            {turns.map((t) => (
              <div key={t.id} className="flex flex-col gap-2">
                <div className="ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-4 py-2 text-sm text-primary-foreground">{t.q}</div>
                {t.a ? <AnswerCard a={t.a} onAsk={ask} /> : <Skeleton className="h-40" />}
              </div>
            ))}
            <div ref={endRef} />
          </div>

          {/* On narrow screens the other questions sit above the box as a scrolling row. */}
          {turns.length > 0 && (
            <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 lg:hidden" aria-label="More questions">
              {SUGGESTIONS.filter((s) => !asked.has(s)).map((s) => (
                <Button key={s} variant="outline" size="sm" className="shrink-0" onClick={() => ask(s)}>{s}</Button>
              ))}
            </div>
          )}

          <form
            className="sticky bottom-4 z-20 flex items-center gap-2 rounded-xl border bg-background/95 p-2 shadow-sm backdrop-blur"
            onSubmit={(e) => { e.preventDefault(); ask(text) }}
          >
            <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. How late is the 119 at 6 PM on weekdays?" aria-label="Your question" className="border-0 shadow-none focus-visible:ring-0" autoFocus />
            <Button type="button" variant="ghost" size="icon" aria-label="What can I ask?" onClick={() => ask('help')}><CircleHelp /></Button>
            {turns.length > 0 && <Button type="button" variant="ghost" size="icon" aria-label="Clear the conversation" onClick={() => setTurns([])}><Trash2 /></Button>}
            <Button type="submit" size="icon" aria-label="Ask" disabled={!text.trim()}><SendHorizontal /></Button>
          </form>
          {!store && <p className="text-center text-xs text-muted-foreground">Loading the data (about 9 MB, once per visit)…</p>}
        </div>

        {turns.length > 0 && (
          <aside className="hidden lg:block" aria-label="More questions">
            <div className="sticky top-24 flex flex-col gap-2 rounded-xl border p-3">
              <div className="px-2 text-sm font-medium">More questions</div>
              {more}
              <p className="px-2 text-xs text-muted-foreground">Ticked ones are already answered. Or type your own question in the box.</p>
            </div>
          </aside>
        )}
      </div>
    </div>
  )
}
