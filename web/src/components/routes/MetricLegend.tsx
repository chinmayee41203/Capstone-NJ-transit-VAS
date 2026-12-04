import { METRICS } from '@/viz/data.js'
import type { Metric } from '@/lib/selection'

// Five-step sequential scale shared by the map, heatmap, profile dots and timeline strip.
export function MetricLegend({ metric }: { metric: Metric }) {
  const m = METRICS[metric]
  return (
    <div className="flex flex-col gap-1 text-xs text-muted-foreground">
      <div>{m.label} · better → worse</div>
      <div className="flex gap-0.5">
        {m.legend.map((t: string, k: number) => (
          <div key={t} className="flex flex-col gap-1">
            <i className="swatch" style={{ background: `var(--seq-${k})` }} />
            <span className="text-[11px] tabular-nums">{t}</span>
          </div>
        ))}
        <div className="flex flex-col gap-1">
          <i className="swatch" style={{ background: 'var(--nodata)', opacity: 0.6 }} />
          <span className="text-[11px]">too few</span>
        </div>
      </div>
    </div>
  )
}
