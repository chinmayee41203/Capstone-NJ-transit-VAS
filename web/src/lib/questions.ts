// "Start with a question" for the Hubs and Independent Analysis pages, like the All routes cards.
// Every number is computed live from the page's own data files, so the answers update when the data is
// rebuilt. A story's `hash` is a small query string the page reads to open the matching view.
import { stats, sumHours } from '@/components/hubs/HubMode'
import type { Story } from '@/components/routes/StoryCards'

const pct = (v: number) => `${Math.round(v)}%`
const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`
const lateBy = (m: number) => { const v = Math.round(m); return v === 0 ? 'on time' : v < 0 ? `${-v} min early` : `${v} min late` }

// hub_mode.json keys -> names used in hubs.json
export const HUB_KEYS: Record<string, string> = { pabt: 'Port Authority', jsq: 'Journal Square', hob: 'Hoboken', npk: 'Newark Penn', sec: 'Secaucus' }
const MIN_N = 30, MIN_LATE = 50

function reading(p: number | null | undefined, n: number) {
  if (p == null || n < MIN_LATE) return 'too few trips to read'
  return p > 52.5 ? 'carried out of the terminal' : p >= 47.5 ? 'about half and half' : 'built up on the road'
}

// Scroll to a card once the view it lives in has rendered (a tab switch mounts its charts a moment later).
export function scrollToTarget(id: string) {
  let tries = 0
  const go = () => {
    const el = document.getElementById(id)
    if (el) el.scrollIntoView({ behavior: tries ? 'auto' : 'smooth', block: 'start' })
    if (++tries < 4) setTimeout(go, 250)
  }
  setTimeout(go, 120)
}

// ---------------------------------------------------------------- Hubs
export function buildHubQuestions(hubMode: any, hubs: any, slack: any, key: string): Story[] {
  const out: Story[] = []
  const name = hubMode?.hubs?.find((h: any) => h.key === key)?.name ?? HUB_KEYS[key]
  const lo = hubMode?.bins?.lo ?? -10

  // 1. Worst and best time to arrive, weekdays.
  const arr = hubMode?.hist?.[key]?.arrive?.weekday as number[][] | undefined
  if (arr) {
    const hrs = arr.map((h, hour) => ({ hour, ...stats(h, lo) })).filter((x) => x.n >= MIN_N && x.hour >= 6 && x.hour <= 21)
    if (hrs.length > 2) {
      const worst = hrs.reduce((a, b) => (b.p50 > a.p50 ? b : a))
      const best = hrs.reduce((a, b) => (b.onTime > a.onTime ? b : a))
      out.push({
        q: `When is the worst time to arrive at ${name}?`,
        finding: `On weekdays, buses due at ${name} around ${hourLabel(worst.hour)} are typically ${lateBy(worst.p50)}, and 9 in 10 get there within ${Math.ceil(worst.p90)} min of the timetable. ` +
          `The most dependable hour is around ${hourLabel(best.hour)}: ${pct(best.onTime)} on time, typically ${lateBy(best.p50)}.`,
        steps: ['Open “Plan my trip”.', `Pick ${name} and “Arriving at”.`, 'Choose Weekdays.', `Click the ${hourLabel(worst.hour)} bar in “Through the day”.`],
        hash: `tab=plan&hub=${key}&dir=arrive&days=weekday&hour=${worst.hour}`,
        target: 'hub-plan',
      })
    }
  }

  // 2. How early to be at the stop when leaving at 5 PM, weekdays.
  const lv = hubMode?.hist?.[key]?.leave?.weekday as number[][] | undefined
  if (lv) {
    let s = stats(lv[17] ?? [], lo)
    if (s.n < MIN_N) s = stats(sumHours(lv, [16, 17, 18]), lo)
    if (s.n >= MIN_N) {
      const early = Math.max(0, Math.ceil(-s.p05))
      out.push({
        q: `How early should I be at the stop leaving ${name} at 5 PM?`,
        finding: `${pct(s.early)} of weekday buses left ${name} more than a minute ahead of schedule, so ` +
          `${early === 0 ? 'being there at the timetable time is enough' : `be at the stop ${early} min before the timetable time`} to catch 19 in 20. ` +
          `The typical bus left ${lateBy(s.p50)}; ${pct(s.onTime)} left on time (${s.n.toLocaleString()} buses).`,
        steps: ['Open “Plan my trip”.', `Pick ${name} and “Leaving from”.`, 'Choose Weekdays and 5 PM – 6 PM.'],
        hash: `tab=plan&hub=${key}&dir=leave&days=weekday&hour=17`,
        target: 'hub-plan',
      })
    }
  }

  // 3. Carried or built up at this hub.
  const hn = HUB_KEYS[key]
  const pm = hubs?.summary?.find((r: any) => r.hub === hn && r.period === 'PM')
  const am = hubs?.summary?.find((r: any) => r.hub === hn && r.period === 'AM')
  if (pm && am) {
    out.push({
      q: `Are buses late leaving ${name}, or do they fall behind on the road?`,
      finding: `In the evening rush, ${pct(pm.carried_after)} of late buses leaving ${name} were already late at the gate (${pm.late_after.toLocaleString()} late trips): ${reading(pm.carried_after, pm.late_after)}. ` +
        `In the morning rush it's ${pct(am.carried_after)}: ${reading(am.carried_after, am.late_after)}. Measured at the terminal from Nov 20.`,
      steps: ['Open “Late from the terminal, or on the road?”.', `In “Leaving the hub vs the end of the trip”, pick ${hn}.`, 'Compare the grey bars (at the gate) with the blue ones (end of the trip).'],
      hash: `tab=carried&hub=${key}`,
      target: 'gate-vs-end',
    })
  }

  // 4. Weekdays vs weekends.
  if (pm && pm.late_after_weekend >= MIN_LATE) {
    const s = slack?.by_day
    const sd = (d: string) => s?.find((r: any) => r.period === 'PM' && r.days === d)
    const why = key === 'pabt' && sd('weekday') && sd('weekend')
      ? ` Weekend layovers aren't shorter (${sd('weekend').median_layover_min} vs ${sd('weekday').median_layover_min} min), but inbound buses arrive later and use them up more often (${pct(sd('weekend').no_slack_pct)} vs ${pct(sd('weekday').no_slack_pct)} of turns).`
      : ''
    out.push({
      q: `Are weekends different at ${name}?`,
      finding: `Evening rush: on weekdays ${pct(pm.carried_after_weekday)} of late buses were late leaving the gate (${reading(pm.carried_after_weekday, pm.late_after_weekday)}); on weekends ${pct(pm.carried_after_weekend)} (${reading(pm.carried_after_weekend, pm.late_after_weekend)}).${why}`,
      steps: ['Open “Late from the terminal, or on the road?”.', 'Read the Weekdays and Weekends columns of the table.', key === 'pabt' ? 'Scroll to “Why weekends are different at Port Authority”.' : 'Switch the gate vs end-of-trip chart to Weekends.'],
      hash: `tab=carried&hub=${key}`,
      target: key === 'pabt' ? 'weekend-slack' : 'gate-vs-end',
    })
  }
  return out
}

// ---------------------------------------------------------------- Independent Analysis
export function buildPersonalQuestions(data: any): Story[] {
  const out: Story[] = []
  const routes = (data?.routes ?? []).filter((r: any) => !r.variant)
  if (!routes.length) return out

  // 1. Least and most reliable in the weekday evening rush.
  const evening = routes.map((r: any) => {
    const rows = r.hourly.filter((x: any) => x.days === 'weekday' && x.h >= 16 && x.h <= 18)
    const n = rows.reduce((a: number, x: any) => a + x.arrivals, 0)
    return { r, n, on: n ? rows.reduce((a: number, x: any) => a + x.arrivals * x.on_time_pct, 0) / n : 0 }
  }).filter((x: any) => x.n > 500)
  if (evening.length > 1) {
    const worst = evening.reduce((a: any, b: any) => (b.on < a.on ? b : a)), best = evening.reduce((a: any, b: any) => (b.on > a.on ? b : a))
    out.push({
      q: 'Which of my buses is least reliable in the evening rush?',
      finding: `Weekdays 4–7 PM: route ${worst.r.label} (${worst.r.name}) is on time ${pct(worst.on)} of the time, the lowest of my routes. ` +
        `Route ${best.r.label} is the most reliable at ${pct(best.on)}. Across the whole day route ${worst.r.label} is ${pct(worst.r.summary.on_time_pct)} on time.`,
      steps: [`Click route ${worst.r.label}.`, 'Choose Weekdays.', 'Look at “Delay by hour”: the evening rush is shaded.'],
      hash: `route=${worst.r.key}&days=weekday`,
      target: 'delay-card',
    })
  }

  // 2. Crowding.
  const crowd = routes.map((r: any) => {
    const rows = r.crowding.filter((x: any) => x.days === 'weekday' && x.pings >= 200 && x.h >= 6 && x.h <= 21)
    const top = rows.reduce((a: any, b: any) => (!a || b.full_pct > a.full_pct ? b : a), null)
    return top ? { r, top } : null
  }).filter(Boolean) as any[]
  if (crowd.length) {
    crowd.sort((a, b) => b.top.full_pct - a.top.full_pct)
    const [a, b] = crowd
    out.push({
      q: 'Which of my buses fills up most, and when?',
      finding: `Route ${a.r.label} reported itself full ${a.top.full_pct.toFixed(1)}% of the time around ${hourLabel(a.top.h)} on weekdays, the most of my routes.` +
        (b ? ` Next is route ${b.r.label}: ${b.top.full_pct.toFixed(1)}% around ${hourLabel(b.top.h)}.` : '') +
        ' The feed only says "full" or "seats available", so this is how often a bus was full, not a passenger count.',
      steps: [`Click route ${a.r.label}.`, 'Choose Weekdays.', 'Look at “When it’s most crowded”.'],
      hash: `route=${a.r.key}&days=weekday`,
      target: 'crowd-card',
    })
  }

  // 3. If the bus doesn't show up.
  const van = routes.filter((r: any) => r.vanished?.trips >= 5 && r.vanished.median_wait_min != null)
  if (van.length) {
    const worst = van.reduce((a: any, b: any) => (b.vanished.median_wait_min > a.vanished.median_wait_min ? b : a))
    const list = [...van].sort((a: any, b: any) => a.vanished.median_wait_min - b.vanished.median_wait_min).map((r: any) => `${r.label}: ${r.vanished.median_wait_min} min`).join(', ')
    out.push({
      q: 'If my bus breaks down, how long until the next one?',
      finding: `When a bus stopped reporting mid-route, the next bus on the same route came a median of: ${list}. ` +
        `Route ${worst.label} waits longest; 9 in 10 waits were within ${worst.vanished.p90_wait_min} min, against a normal daytime bus every ${worst.daytime_headway_min ?? '?'} min.`,
      steps: [`Click route ${worst.label}.`, 'Look at “If a bus breaks down”.'],
      hash: `route=${worst.key}`,
      target: 'breakdown-card',
    })
  }

  // 4. Does a late bus stay late?
  const hand = routes.filter((r: any) => r.handling?.next_late_after_late_pct != null)
  if (hand.length) {
    const w = hand.reduce((a: any, b: any) => (b.handling.next_late_after_late_pct > a.handling.next_late_after_late_pct ? b : a))
    const h = w.handling
    out.push({
      q: 'Does a late bus make the next trip late too?',
      finding: `On route ${w.label}, when a trip ran late, the same bus's next trip was late ${pct(h.next_late_after_late_pct)} of the time, against ${pct(h.next_late_after_on_time_pct)} after an on-time trip. ` +
        `Of buses that started more than 5 min late, only ${pct(h.late_start_ended_on_time_pct)} caught up by the end.`,
      steps: [`Click route ${w.label}.`, 'Look at “How delays are handled”.'],
      hash: `route=${w.key}`,
      target: 'handling-card',
    })
  }
  return out
}
