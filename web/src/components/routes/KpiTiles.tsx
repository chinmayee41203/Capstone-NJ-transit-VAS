import { Card, CardContent } from '@/components/ui/card'
import { fmtCount, MIN_KPI } from '@/lib/selection'

type Summary = { n: number; ok: number; l10: number; median: number; p90: number }

function Tile({ label, value, unit, foot }: { label: string; value: string | null; unit?: string; foot: string }) {
  return (
    <Card className="gap-1 py-4">
      <CardContent className="px-4">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="mt-1 text-2xl font-semibold tracking-tight">
          {value ?? '–'}
          {value != null && unit && <span className="ml-1 text-sm font-medium text-muted-foreground">{unit}</span>}
        </div>
        <div className="mt-0.5 text-xs text-muted-foreground">{value == null ? 'Too few arrivals' : foot}</div>
      </CardContent>
    </Card>
  )
}

export function KpiTiles({ s }: { s: Summary }) {
  const enough = s.n >= MIN_KPI
  const pct = (x: number) => (enough ? String(Math.round((100 * x) / s.n)) : null)
  const mins = (v: number) => (enough ? Math.abs(v).toFixed(1) : null)
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
      <Tile label="On time" value={pct(s.ok)} unit="%" foot="1 min early to 5 min late" />
      <Tile label="More than 10 min late" value={pct(s.l10)} unit="%" foot="Share of arrivals" />
      <Tile label="Typical delay" value={mins(s.median)} unit={s.median < 0 ? 'min early' : 'min late'} foot="Median, approximate" />
      <Tile label="Leave a buffer of" value={mins(Math.max(0, s.p90))} unit="min" foot="9 in 10 buses arrive within this" />
      <Tile label="Arrivals observed" value={s.n ? fmtCount(s.n) : null} foot="Bus × stop arrivals in selection" />
    </div>
  )
}
