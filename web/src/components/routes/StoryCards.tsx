import { useState } from 'react'
import { ChevronDown, ChevronRight, Compass } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'

export type Story = { q: string; finding: string; steps: string[]; hash: string; target: string }

type Props = {
  stories: Story[]
  onShow: (s: Story) => void
  hubs?: { key: string; label: string }[]
  hub?: string
  onHubChange?: (key: string) => void
  pickLabel?: string
  hint?: string
  /** Narrow panel beside another view (Hubs page): boxed, one column, question titles shown while closed. */
  side?: boolean
}

// "Start with a question": guided explorations whose numbers are computed live from the data,
// either for all of NJ or for the buses at one hub.
export function StoryCards({ stories, onShow, hubs, hub, onHubChange, pickLabel = 'Questions about', hint = 'Pick where you travel. Each question opens a view you can keep exploring.', side = false }: Props) {
  // Closed until the reader opens it, so each page starts with its main view.
  const [open, setOpen] = useState(false)
  return (
    <section className={side ? 'flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-sm' : 'flex flex-col gap-3'}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button type="button" className="flex items-center gap-2 text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? <ChevronDown className="size-4 text-muted-foreground" /> : <ChevronRight className="size-4 text-muted-foreground" />}
          <Compass className="size-4" />
          <span className="font-semibold">Start with a question</span>
        </button>
        {open && hubs && onHubChange && (
          <ToggleGroup type="single" variant="outline" size="sm" value={hub} onValueChange={(v) => v && onHubChange(v)} aria-label={pickLabel} className="flex-wrap">
            {hubs.map((h) => <ToggleGroupItem key={h.key} value={h.key}>{h.label}</ToggleGroupItem>)}
          </ToggleGroup>
        )}
        {open && !side && <span className="hidden text-sm text-muted-foreground xl:inline">{hint}</span>}
      </div>
      {side && <p className="text-sm text-muted-foreground">{hint}</p>}
      {side && !open && stories.length > 0 && (
        <ol className="flex flex-col gap-1.5 text-sm">
          {stories.map((s, i) => (
            <li key={s.q}>
              <button type="button" className="flex w-full gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted" onClick={() => setOpen(true)}>
                <span className="text-muted-foreground tabular-nums">{i + 1}.</span><span>{s.q}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
      {open && (
        <div className={`grid gap-3 ${side ? 'md:grid-cols-2 lg:grid-cols-1' : stories.length > 3 ? 'md:grid-cols-2 xl:grid-cols-4' : 'lg:grid-cols-3'}`}>
          {stories.map((s, i) => (
            <Card key={s.q} className="gap-3">
              <CardHeader>
                <CardDescription className="text-xs">Question {i + 1}</CardDescription>
                <CardTitle className="text-base">{s.q}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-3 text-sm text-muted-foreground">
                <p>{s.finding}</p>
                <details className="text-xs">
                  <summary className="cursor-pointer select-none">How to get there yourself</summary>
                  <ol className="mt-2 list-decimal space-y-1 pl-5">
                    {s.steps.map((t) => <li key={t}>{t}</li>)}
                  </ol>
                </details>
              </CardContent>
              <CardFooter>
                <Button size="sm" onClick={() => onShow(s)}>Show me</Button>
              </CardFooter>
            </Card>
          ))}
          {stories.length === 0 && <p className="text-sm text-muted-foreground">Not enough data for questions here yet.</p>}
        </div>
      )}
    </section>
  )
}
