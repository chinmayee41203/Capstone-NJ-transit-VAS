// "Ask the data": turns a typed question into a filter over the recorded data and answers it.
// No AI model and no server: fixed rules read the question for a route, hub or stop, days, times and
// what is being asked, then compute the answer in the browser from the same files the views use.
// Every answer says how it read the question and how the number was worked out, and links to the view.
import { quantileFromBins } from '@/viz/data.js'
import { HUB_AREAS, hubStops } from '@/viz/hubStories.js'
import { stats, sumHours } from '@/components/hubs/HubMode'

export type Ctx = { S: any; hubMode: any; hubs: any; personal: any; slack: any }

export type Answer = {
  kind: 'answer' | 'cant' | 'help'
  title: string
  lead: string
  points?: string[]
  chart?: { data: { label: string; value: number; hi?: boolean; x?: number }[]; unit: '%' | 'min' | 'trips'; caption: string; band?: [number, number]; xUnit?: string }
  table?: { head: string[]; rows: (string | number)[][] }
  link?: { to: string; label: string }
  understood: string[]
  method: string[]
  findOut?: string[]
}

type Intent = 'help' | 'cant' | 'fare' | 'crowd' | 'breakdown' | 'cancel' | 'handling' | 'why' | 'carried' | 'weekend' |
  'buffer' | 'where' | 'when' | 'worst' | 'best' | 'compare' | 'summary' | 'unknown'

export type Query = {
  text: string
  routes: number[]
  hub?: string
  stops?: Set<number>
  stopName?: string
  days?: 0 | 1
  bothDays?: boolean
  hours?: [number, number]
  hour?: number
  timeLabel?: string
  assumed?: string
  dir?: 'leave' | 'arrive'
  intent: Intent
  cant?: { title: string; why: string; findOut: string[] }
}

// ---------------------------------------------------------------- small helpers
const H = (h: number) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`
const span = (a: number, b: number) => `${H(a)}–${H((b + 1) % 24)}`
const P = (x: number, n: number) => (n ? Math.round((100 * x) / n) : 0)
const lateBy = (m: number) => { const v = Math.round(m); return v === 0 ? 'on time' : v < 0 ? `${-v} min early` : `${v} min late` }
const MIN_N = 200
const HUB_NAME: Record<string, string> = { pabt: 'Port Authority', jsq: 'Journal Square', hob: 'Hoboken', npk: 'Newark Penn', sec: 'Secaucus' }
const HUB_RE: [string, RegExp][] = [
  ['pabt', /\b(the )?(port authority( bus terminal)?|pabt|42nd st(reet)?|midtown|manhattan|new york( city)?|nyc)\b/i],
  ['jsq', /\b(journal s(q|quare)( transportation center)?|jsq)\b/i],
  ['hob', /\bhoboken( terminal| station)?\b/i],
  ['npk', /\bnewark( penn)?( station)?\b/i],
  ['sec', /\bsecaucus( junction)?\b/i],
]
const hubSetCache = new Map<string, Set<number>>()
function hubSet(S: any, key: string): Set<number> {
  if (!hubSetCache.has(key)) hubSetCache.set(key, hubStops(S, HUB_AREAS.find((h: any) => h.key === key)))
  return hubSetCache.get(key)!
}
const dow = (s: string) => new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10))).getUTCDay()

function to24(h: number, ap?: string) {
  const a = ap?.replace(/\./g, '').toLowerCase()
  if (a === 'pm' && h < 12) return h + 12
  if (a === 'am' && h === 12) return 0
  return h
}

// Common misspellings and shorthand, fixed before reading.
const TYPOS: [RegExp, string][] = [
  [/\bweekdys\b|\bwkdays?\b|\bweek days\b/g, 'weekdays'], [/\bwkends?\b|\bwknds?\b|\bweek ends?\b/g, 'weekends'],
  [/\bmornin\b|\bmorng\b|\bmrng\b/g, 'morning'], [/\bevng\b|\bevenin\b|\beve\b/g, 'evening'], [/\brelaible\b|\breliabel\b|\brelible\b/g, 'reliable'],
  [/\bbusses\b/g, 'buses'], [/\bcrowdd\b|\bcrouded\b/g, 'crowded'], [/\bdelayd\b|\bdeleyed\b/g, 'delayed'], [/\blat3\b/g, 'late'],
  [/\brush hr\b/g, 'rush hour'], [/\bu\b/g, 'you'], [/\bpls\b|\bplz\b|\bplease\b/g, ''], [/\bwhats\b/g, "what's"], [/\bhows\b/g, "how's"],
  [/\btmrw\b|\btmr\b/g, 'tomorrow'], [/\bavg\b/g, 'average'], [/\bsched\b/g, 'schedule'],
]

// ---------------------------------------------------------------- reading the question
export function parse(text: string, S: any): Query {
  const q: Query = { text, routes: [], intent: 'unknown' }
  let t = ' ' + text.toLowerCase().replace(/[’']/g, "'").replace(/[?!]+/g, ' ').replace(/\s+/g, ' ') + ' '
  for (const [re, w] of TYPOS) t = t.replace(re, w)

  // Questions the data can't answer: say so, and how to find out.
  // Arithmetic and other number puzzles aren't route numbers.
  if (/\b(plus|minus|divided by|multiplied by|equals|square root)\b|\d\s*[+*/=^]\s*\d/.test(t)) return q
  const cant = cantAnswer(t)
  if (cant) { q.intent = 'cant'; q.cant = cant; return q }
  if (/^\s*(help|hi|hello|hey|yo|hiya|good (morning|afternoon|evening)|examples?|what do you know|who are you|what are you)\s*$/.test(t) ||
      /^\s*(what can (i|you) (ask|do)|how do (i|you) (use|work)( this)?|what (questions|kind of questions) can i ask)\b/.test(t)) { q.intent = 'help'; return q }
  t = t.replace(/^\s*(hey|hi|hello|yo|so|um+|uh+|ok(ay)?|quick q:?|question:?)\b[,:]?/, ' ')

  // Times. Ranges first, then single times, then words.
  const AP = '(a\\.?m\\.?|p\\.?m\\.?)'
  let m = new RegExp(`\\b(?:between|from)?\\s*(\\d{1,2})(?::\\d{2})?\\s*${AP}?\\s*(?:and|to|-|–|until|till)\\s*(\\d{1,2})(?::\\d{2})?\\s*${AP}\\b`).exec(t)
  if (m && +m[1] <= 12 && +m[3] <= 12) {
    let a = to24(+m[1], m[2] ?? m[4]), b = to24(+m[3], m[4])
    if (b <= a) [a, b] = [b, a]
    q.hours = [a, Math.max(a, b - 1)]
    q.timeLabel = span(q.hours[0], q.hours[1])
    t = t.replace(m[0], ' ')
  }
  if (!q.hours && (m = /\b(?:between|from)\s+(\d{1,2})\s*(?:and|to|-|–)\s*(\d{1,2})\b(?!\s*(min|minute|mile|mi\b|%|stop))/.exec(t)) && +m[1] >= 1 && +m[1] <= 12 && +m[2] >= 1 && +m[2] <= 12) {
    const pm = (h: number) => (h <= 7 ? h + 12 : h)
    let a = pm(+m[1]), b = pm(+m[2])
    if (b <= a) [a, b] = [b, a]
    q.hours = [a, Math.max(a, b - 1)]
    q.timeLabel = span(q.hours[0], q.hours[1])
    q.assumed = `I read “${m[1]} and ${m[2]}” as ${q.timeLabel}.`
    t = t.replace(m[0], ' ')
  }
  if (!q.hours) {
    m = new RegExp(`\\b(\\d{1,2})(?::(\\d{2}))?\\s*${AP}(?=\\W)`).exec(t) ?? /\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(t)
    if (m && +m[1] <= 23) {
      q.hour = m[3] ? to24(+m[1], m[3]) : +m[1]
      t = t.replace(m[0], ' ')
    } else if ((m = /\b(at|around|by|after|before|until|till|about|for)\s+(\d{1,2})\b(?!\s*(min|minute|mile|mi\b|%|stop|hour|hr|day|week))/.exec(t)) && +m[2] >= 1 && +m[2] <= 12) {
      const h = +m[2]
      q.hour = h <= 6 ? h + 12 : h
      q.assumed = `I read “${m[2]}” as ${H(q.hour)}.`
      t = t.replace(m[0], ' ')
    } else if (/\bnoon\b/.test(t)) q.hour = 12
    else if (/\bmidnight\b/.test(t)) q.hour = 0
  }
  if (q.hour != null) { q.hours = [q.hour, q.hour]; q.timeLabel = `around ${H(q.hour)}` }
  if (!q.hours) {
    const words: [RegExp, [number, number], string][] = [
      [/\b(early morning|before dawn)\b/, [4, 5], 'early morning (4–6 AM)'],
      [/\b(morning|am rush|a\.m\. rush|commute in|to work)\b/, [6, 8], 'morning rush (6–9 AM)'],
      [/\b(evening|pm rush|p\.m\. rush|after work|going home|commute home|home from work)\b/, [16, 18], 'evening rush (4–7 PM)'],
      [/\b(afternoon)\b/, [12, 15], 'afternoon (12–4 PM)'],
      [/\b(midday|lunch)\b/, [11, 13], 'midday (11 AM–2 PM)'],
      [/\b(late night|late at night|overnight|after midnight|early hours)\b/, [0, 4], 'overnight (12–5 AM)'],
      [/\b(night|nighttime)\b/, [20, 23], 'night (8 PM–12 AM)'],
    ]
    for (const [re, h, label] of words) if (re.test(t)) { q.hours = h; q.timeLabel = label; break }
  }

  // Days.
  const wkend = /\b(weekends?|saturdays?|sundays?|sat|sun)\b/.test(t)
  const wkday = /\b(weekdays?|work ?days?|mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|mon-fri|during the week|in the week|work week|monday to friday)\b/.test(t)
  if (wkend && wkday) q.bothDays = true
  else if (wkend) q.days = 1
  else if (wkday) q.days = 0

  // Hub, and whether the question is about leaving it or arriving at it.
  for (const [key, re] of HUB_RE) {
    const hm = re.exec(t)
    if (!hm) continue
    q.hub = key
    const before = t.slice(0, hm.index)
    if (/\b(to|into|reach\w*|arriv\w*( at| in)?|get(ting)?( in)?to)\s+(the\s+)?$/.test(before)) q.dir = 'arrive'
    else if (/\b(from|out of|leav\w*|depart\w*( from)?)\s+(the\s+)?$/.test(before)) q.dir = 'leave'
    t = t.replace(re, ' ')
    break
  }
  if (!q.dir && /\b(arriv\w*|get(ting)? (in)?to|reach\w*|coming in(to)?)\b/.test(t)) q.dir = 'arrive'
  if (!q.dir && /\b(leav\w*|depart\w*|out of|catch\w*|board\w*)\b/.test(t)) q.dir = 'leave'

  // Routes: "route 119", "the 119 bus", or a bare number that is a route.
  const shortToIdx = new Map<string, number>(S.routes.map((r: any, i: number) => [String(r.short).toLowerCase(), i]))
  const add = (s: string) => { const i = shortToIdx.get(s.toLowerCase()); if (i != null && !q.routes.includes(i)) q.routes.push(i) }
  for (const mm of t.matchAll(/\b(?:route|bus|line|#|no\.?)\s*(\d{1,3}[a-z]?)\b/g)) add(mm[1])
  for (const mm of t.matchAll(/\b(\d{1,3}[a-z]?)\s*(?:bus|route|line)\b/g)) add(mm[1])
  const named = /\b(?:route|bus|line|#)\s*(\d{1,4}[a-z]?)\b/.exec(t)
  if (named && !shortToIdx.has(named[1].toLowerCase())) {
    q.intent = 'cant'
    q.cant = { title: `There’s no route ${named[1].toUpperCase()} in this data`, why: `The feed recorded ${S.routes.length} NJ Transit bus routes between Nov 5 and Dec 13, and ${named[1].toUpperCase()} isn’t one of them.`, findOut: ['Check the number on NJ Transit’s route list. Some routes share a number with a letter (like 88 and 88C).', 'If it’s a new or seasonal route, it would show up once the collector records it.'] }
    return q
  }
  const busContext = BUS_WORDS.test(t) || /\b(the|compare|vs|versus|or|and|take|ride|catch|my|is|a|than)\s+\d/.test(t) || /\d\s+(vs|versus|or)\b/.test(t)
  if (busContext) for (const mm of t.matchAll(/(?<![\d:.])(?<!\b(?:top|first|last|worst|best)\s)\b(\d{1,3}[a-z]?)\b(?!\s*(?:min|mins|minutes?|miles?|mi\b|%|percent|stops?|times?|hours?|hrs?|days?|weeks?|routes|buses|lines|am\b|pm\b|in\s+10|out of))/g)) add(mm[1])

  // A named stop: "at Kennedy Blvd and Sip Ave", "stop Bergen Ave".
  if (!q.hub) {
    const sm = /\b(?:at|near|stop|from|to)\s+(?:the\s+)?([a-z0-9 .&'/-]{4,40}?)(?=\s+(?:on|in|during|around|between|by|after|before|weekdays?|weekends?|morning|evening|rush|for|vs)\b|[?.,!]|\s*$)/.exec(t)
    if (sm) {
      const norm = (x: string) => x.replace(/\bstreet\b/g, 'st').replace(/\bavenue\b/g, 'ave').replace(/\bboulevard\b/g, 'blvd').replace(/\broad\b/g, 'rd')
        .replace(/\b(john f\.? kennedy|kennedy)\b/g, 'jfk').replace(/\bmartin luther king( jr\.?)?\b/g, 'mlk').replace(/\s*(&|\band\b)\s*/g, ' at ')
      const phrase = norm(sm[1].trim())
      if (!/^(work|home|school|the stop|my stop|night|time|all|be|leave|get|make|catch)\b/.test(phrase) && phrase.length >= 4) {
        const labels: string[] = S.stopLabel.map((s: string) => s.toLowerCase())
        const toks = phrase.split(/\s+/).filter((w) => w && !['at', 'the', 'of'].includes(w))
        let best = -1, bestScore = -1
        for (let s = 0; s < S.nStops; s++) {
          const l = labels[s]
          const exact = l.includes(phrase)
          if (!exact && !toks.every((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(l))) continue
          const score = (exact ? 1e7 : 0) + (S.stopStart[s + 1] - S.stopStart[s])
          if (score > bestScore) { best = s; bestScore = score }
        }
        if (best >= 0) {
          const label = labels[best]
          q.stops = new Set(labels.map((l, s) => (l === label ? s : -1)).filter((s) => s >= 0))
          q.stopName = S.stopLabel[best]
        }
      }
    }
  }

  q.intent = intentOf(t, q)
  return q
}

function intentOf(t: string, q: Query): Intent {
  const has = (re: RegExp) => re.test(t)
  const entity = q.routes.length > 0 || !!q.hub || !!q.stops
  const busy = entity || BUS_WORDS.test(t)
  if (has(/\b(fares?|tickets?|zones?|monthly pass|bus pass|weekly pass|ten trip)\b/) || (busy && has(/\b(cost|price|how much (is|does|for|to ride))\b/))) return 'fare'
  if (has(/\b(crowd\w*|full|packed|seats?|standing room|busiest|room on)\b/) && !has(/\bfull trip\b|\bdelay/)) return 'crowd'
  if (has(/\b(breaks? ?down|broke down|vanish\w*|disappear\w*|(doesn'?t|does not|didn'?t|did not|never) (come|comes|came|show|shows|arrive)|no[- ]show|ghost bus|next bus|wait for the next)\b/)) return 'breakdown'
  if (has(/\bcancel\w*\b/)) return 'cancel'
  if (has(/\b(catch(es)? up|make[s]? up time|make (up|it) up|recover\w*|next trip|stays? late|starts? late)\b/)) return 'handling'
  if (q.routes.length === 1 && has(/\b(where|which (stretch|part|stop|stops|section)|lose[s]? time|losing time|slow(s)? down|fall(s)? behind|get(s)? delayed|slowest)\b/) && !has(/\bwhy\b|\bcause/)) return 'where'
  if (has(/\b(terminal|gate|carried|built up|build up|builds up|fall(s)? behind|on the road|already late|come[s]? from|traffic)\b/) && !has(/\bwhat causes\b/)) return 'carried'
  if (has(/\b(why|what causes|cause[sd]? of|reason[s]? for)\b/)) return 'why'
  if (q.routes.length >= 2) return 'compare'
  const wk = has(/\b(weekends?|saturdays?|sundays?)\b/)
  if (q.bothDays || (wk && has(/\b(different|differ\w*|vs|versus|compared?|than|worse|better|change)\b/))) return 'weekend'
  if (has(/\b(how early|buffer|leave home|how much time|extra time|plan(ning)? (my|a) trip|be at the stop|when should i (leave|be|get)|on time for|allow|give myself|margin|make (my|a|the) (train|connection|meeting|class|appointment|flight)|to be safe|need to (get|be) (to|at))\b/)) return 'buffer'
  if (q.routes.length >= 2) return 'compare'
  if (has(/\b(where|which (stretch|part|stop|stops|section))\b/) && busy) return 'where'
  const timeWord = has(/\b(when|what time|which hour|what hour|time of day|time to)\b/)
  if (busy && has(/\b(worst|least reliable|most late|latest|unreliable|slowest|most delayed|most delays|always late|avoid|rank\w*|most behind)\b/)) return timeWord ? 'when' : 'worst'
  if (busy && has(/\b(best|most reliable|most punctual|least late|fastest|least delayed|on time the most|most on time)\b/)) return timeWord ? 'when' : 'best'
  if (busy && timeWord) return 'when'
  if (busy && has(/\b(on time|late|delay\w*|reliab\w*|punctual|how bad|how good|how is|how's|typical|usually|average)\b/)) return 'summary'
  if (entity) return 'summary'
  // Broad questions ("what's the scenario on weekdays?", "how are buses doing?"): an overview of the scope.
  if (q.days != null || q.hours || BUS_WORDS.test(t) || OVERVIEW_WORDS.test(t)) return 'summary'
  return 'unknown'
}

// Words that mark a question as being about buses, and words that ask for an overview.
const BUS_WORDS = /\b(bus|buses|route|routes|njt|nj transit|transit|stop|stops|commut\w*|rush|late|lateness|delay\w*|on time|reliab\w*|punctual|timetable|schedule\w*|hub|hubs|terminal|ride|riding|trip|trips|service|cancel\w*|crowd\w*)\b/
const OVERVIEW_WORDS = /\b(scenario|overview|overall|in general|generally|situation|status|summary|picture|how (are|is) (things|it)|what'?s (it|the deal) like)\b/

function cantAnswer(t: string): Query['cant'] | null {
  if (/\b(how many (people|passengers|riders)|ridership|passenger counts?|number of (people|passengers|riders))\b/.test(t)) return {
    title: 'Passenger numbers aren’t in this data',
    why: 'The live feed reports where buses are and when they reach stops. It never counts passengers: the only crowding signal is a bus reporting itself “full” or “seats available”.',
    findOut: ['Ask “when is the 119 most crowded?” to see how often a bus reported itself full.', 'For real counts I would request NJ Transit’s automatic passenger counter (APC) data or use its published ridership reports, then join them by route and hour.'],
  }
  if (/\b(weather|rain\w*|snow\w*|storm|ice|icy|cold|heat)\b/.test(t)) return {
    title: 'Weather isn’t in this data',
    why: 'The project recorded buses, not weather, so it can’t say whether rain or snow made buses later.',
    findOut: ['I would download daily weather for Newark airport (NOAA) for Nov 5–Dec 13, label each day wet or dry, and compare on-time % on those days with the same hours and routes.', 'Five weeks gives only a handful of storm days, so I would keep collecting through the winter first.'],
  }
  if (/\b(trains?|rail|light rail|path\b|hblr|ferry|ferries|subway|amtrak)\b/.test(t) && !/\b(bus|route)\b/.test(t)) return {
    title: 'This project covers buses only',
    why: 'The data is NJ Transit’s bus feed. Trains, light rail, PATH and ferries are separate feeds that were not recorded.',
    findOut: ['NJ Transit publishes a rail GTFS-Realtime feed too: the same collector and pipeline could record it with a new feed address.'],
  }
  if (/\b(right now|now|currently|live|at the moment|today|tonight|this morning|this evening|where is my bus|eta)\b/.test(t)) return {
    title: 'This app shows recorded history, not live buses',
    why: 'The answers come from buses recorded Nov 5–Dec 13 2026. Nothing here updates live.',
    findOut: ['For a bus right now, use NJ Transit’s own app or MyBus.', 'Ask the same question without “now” (for example “how late is the 119 in the evening?”) to see what usually happens at that time.', 'A live panel is in the future-scope plan: a small server that relays the feed so the app can show buses running now.'],
  }
  if (/\b(drivers?|operators?) (name|names|who)\b|\b(crime|is it safe|safety|police|accident report)\b/.test(t)) return {
    title: 'That isn’t something this data records',
    why: 'The feed has bus positions, predicted and actual stop times, crowding flags and service alerts. It has no information about drivers, safety or incidents beyond the alert text.',
    findOut: ['NJ Transit’s customer service or public records requests would be the place to ask.'],
  }
  return null
}

// ---------------------------------------------------------------- answering
export function answer(q: Query, ctx: Ctx): Answer {
  const { S } = ctx
  const dates = S.manifest.dates
  const fmt = (s: string) => new Date(`${s}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  const period = `${fmt(dates[0].date)}–${fmt(dates.at(-1).date)}`
  const understood = understoodChips(q, S)
  const base = { understood, method: [] as string[] }

  if (q.intent === 'cant' && q.cant) return { ...base, kind: 'cant', title: q.cant.title, lead: `I don’t know from this data. ${q.cant.why}`, findOut: q.cant.findOut, understood: [] }
  if (q.intent === 'help') return helpAnswer()
  if (q.intent === 'unknown') return {
    ...base, kind: 'cant', title: 'That’s out of my reach', understood: [],
    lead: 'I can only answer questions about the NJ Transit bus system: how late or reliable buses are by route, hub, stop, day and time; when to be at the stop; crowding, breakdowns, cancellations and fares.',
    findOut: ['Try “How are buses on weekdays?”, “How late is the 119 in the evening rush?” or “How early should I be at Port Authority at 5 PM?”.'],
  }

  const ans = (() => {
    switch (q.intent) {
      case 'fare': case 'crowd': case 'breakdown': case 'handling': return personalAnswer(q, ctx)
      case 'cancel': return cancelAnswer(q, ctx, period)
      case 'carried': return carriedAnswer(q, ctx)
      case 'why': return whyAnswer(q, ctx, period)
      case 'weekend': return weekendAnswer(q, ctx)
      case 'buffer': return bufferAnswer(q, ctx)
      case 'compare': return compareAnswer(q, ctx)
      case 'where': return whereAnswer(q, ctx)
      case 'when': return whenAnswer(q, ctx)
      case 'worst': case 'best': return rankAnswer(q, ctx)
      default: return summaryAnswer(q, ctx)
    }
  })()
  ans.understood = understood
  if (q.assumed) ans.method = [q.assumed, ...ans.method]
  ans.method.push(`Data: NJ Transit’s live bus feed as recorded ${period} 2026. On time = 1 min early to 5 min late. Hours are scheduled hours.`)
  return ans
}

function understoodChips(q: Query, S: any) {
  const c: string[] = []
  for (const r of q.routes) c.push(`Route ${S.routes[r].short}`)
  if (q.hub) c.push(HUB_NAME[q.hub])
  if (q.stopName) c.push(`Stop: ${q.stopName}`)
  if (q.bothDays || q.intent === 'weekend') c.push('Weekdays vs weekends')
  else if (q.days != null) c.push(q.days === 0 ? 'Weekdays' : 'Weekends')
  if (q.timeLabel) c.push(q.timeLabel)
  if (q.hub && q.dir) c.push(q.dir === 'leave' ? 'Leaving' : 'Arriving')
  return c
}

function helpAnswer(): Answer {
  return {
    kind: 'help', title: 'What you can ask', understood: [], method: ['Answers come from fixed rules over the recorded data, not an AI model, so each one says how it was worked out.'],
    lead: 'Ask in plain words about NJ Transit buses. Name a route, a hub or a stop, and a day or time if it matters.',
    points: [
      'How reliable: “How late is the 119 in the evening rush?”, “Is the 87 on time on weekends?”',
      'When and where: “When is the 126 worst?”, “Where does the 119 lose time?”, “Worst routes at Journal Square at 5 PM”',
      'Planning: “How early should I be at Port Authority at 5 PM?”, “Buffer for arriving at Hoboken at 8 AM”',
      'Hubs: “Are buses late leaving Port Authority or on the road?”, “Are weekends different at PABT?”',
      'My routes: “When is the 88 most crowded?”, “If the 85 breaks down how long until the next one?”, “Fare for the 119”',
      'Cancellations: “Which routes get cancelled most?”, “Why is the 39 cancelled?”',
    ],
  }
}

// Filter for the cube from the question.
function cube(q: Query, ctx: Ctx, opts: { noHours?: boolean; noDays?: boolean; noRoute?: boolean } = {}) {
  const f: any = {}
  if (q.days != null && !opts.noDays) f.daytype = q.days
  if (q.hours && !opts.noHours) f.hours = q.hours
  if (q.routes.length === 1 && !opts.noRoute) f.route = q.routes[0]
  const stops = q.stops ?? (q.hub ? hubSet(ctx.S, q.hub) : null)
  if (stops) f.stops = stops
  return f
}
function scopeText(q: Query, S: any, opts: { noHours?: boolean; noDays?: boolean; noRoute?: boolean } = {}) {
  const parts: string[] = []
  parts.push(q.routes.length === 1 && !opts.noRoute ? `Route ${S.routes[q.routes[0]].short}` : 'All routes')
  if (q.hub) parts.push(`at ${HUB_NAME[q.hub]}`)
  if (q.stopName) parts.push(`at ${q.stopName}`)
  if (!opts.noDays) parts.push(q.days == null ? 'all days' : q.days === 0 ? 'weekdays' : 'weekends')
  if (!opts.noHours) parts.push(q.timeLabel ?? 'all hours')
  return parts.join(', ')
}
function routesLink(q: Query, S: any, extra: Record<string, string> = {}) {
  const p = new URLSearchParams()
  if (q.routes.length === 1) p.set('route', S.routes[q.routes[0]].id)
  if (q.stops && q.stops.size) p.set('stop', S.stops.id[[...q.stops][0]])
  if (q.hours) p.set('hours', `${q.hours[0]}-${q.hours[1]}`)
  if (q.days != null) p.set('days', q.days === 0 ? 'weekday' : 'weekend')
  for (const [k, v] of Object.entries(extra)) p.set(k, v)
  return { to: `/routes?${p}`, label: 'Open this on All routes' }
}
function hourProfile(S: any, f: any, hi?: [number, number]) {
  const g = S.group({ ...f, hours: undefined }, 24, (i: number) => S.H[i])
  const data: { label: string; value: number; hi?: boolean; h: number; n: number }[] = []
  for (let h = 0; h < 24; h++) if (g.n[h] >= 60) data.push({ h, n: g.n[h], label: H(h).replace(' ', ''), value: P(g.ok[h], g.n[h]), hi: !!hi && h >= hi[0] && h <= hi[1] })
  return data
}
function tooFew(q: Query, S: any, n: number): Answer {
  return {
    kind: 'cant', title: 'Too few buses to say', understood: [], method: [`${n.toLocaleString()} recorded arrivals match ${scopeText(q, S)}.`],
    lead: `I don’t know: only ${n.toLocaleString()} arrivals match that, fewer than the ${MIN_N} I need before I trust a percentage.`,
    findOut: ['Widen the question: drop the hour, or ask about all days.', 'Or keep the collector running longer so the same question has enough buses.'],
  }
}

function summaryAnswer(q: Query, ctx: Ctx): Answer {
  const { S } = ctx
  const f = cube(q, ctx), s = S.summary(f)
  if (s.n < MIN_N) return tooFew(q, S, s.n)
  const sys = S.summary({ daytype: f.daytype, hours: f.hours })
  const scoped = f.route != null || f.stops
  const prof = hourProfile(S, f, q.hours)
  if (!scoped) return overviewAnswer(q, ctx, s, prof)
  return {
    kind: 'answer', understood: [],
    title: scopeText(q, S),
    lead: `${P(s.ok, s.n)}% of buses were on time, the typical bus was ${lateBy(s.median)}, and 9 in 10 were within ${Math.max(0, Math.ceil(s.p90))} min of the timetable.`,
    points: [
      `${P(s.l10, s.n)}% were more than 10 minutes late.`,
      ...(scoped ? [`All NJ Transit buses on the same days and hours: ${P(sys.ok, sys.n)}% on time, typically ${lateBy(sys.median)}.`] : []),
      ...(q.hours && prof.length ? [`Best hour for this scope: ${(() => { const b = prof.reduce((a, x) => (x.value > a.value ? x : a)); return `${H(b.h)} (${b.value}% on time)` })()}.`] : []),
    ],
    chart: prof.length > 3 ? { data: prof, unit: '%', caption: `On time by scheduled hour: ${scopeText(q, S, { noHours: true })}${q.hours ? '. Your hours are highlighted.' : '.'}` } : undefined,
    link: q.hub && !q.routes.length ? { to: `/hubs?tab=plan&hub=${q.hub}&dir=${q.dir ?? 'leave'}&days=${q.days === 1 ? 'weekend' : 'weekday'}&hour=${q.hour ?? (q.hours ? q.hours[0] + 1 : 17)}`, label: `Open ${HUB_NAME[q.hub]} in Plan my trip` } : routesLink(q, S),
    method: [`Counted ${s.n.toLocaleString()} recorded stop arrivals for ${scopeText(q, S)}.`, q.hub ? `“At ${HUB_NAME[q.hub]}” means every stop within 500 m of the terminal.` : ''].filter(Boolean),
  }
}

// No route, hub or stop named: the whole system for the days and hours asked.
function overviewAnswer(q: Query, ctx: Ctx, s: any, prof: ReturnType<typeof hourProfile>): Answer {
  const { S } = ctx
  const day = q.days == null ? 'all days' : q.days === 0 ? 'weekdays' : 'weekends'
  const busy = prof.filter((x) => x.h >= 5 && x.n >= 1000)
  const worst = busy.length ? busy.reduce((a, x) => (x.value < a.value ? x : a)) : null
  const best = busy.length ? busy.reduce((a, x) => (x.value > a.value ? x : a)) : null
  const g = S.byRoute({ daytype: q.days, hours: q.hours })
  let total = 0
  for (let i = 0; i < g.n.length; i++) total += g.n[i]
  const minN = Math.max(500, Math.round(total * 0.001))
  const ranked: { r: number; on: number }[] = []
  for (let r = 0; r < g.n.length; r++) if (g.n[r] >= minN) ranked.push({ r, on: (100 * g.ok[r]) / g.n[r] })
  ranked.sort((a, b) => a.on - b.on)
  const other = q.days != null ? S.summary({ daytype: q.days === 0 ? 1 : 0, hours: q.hours }) : null
  const name = (r: number) => `${S.routes[r].short} (${S.routes[r].long})`
  return {
    kind: 'answer', understood: [], title: `Overview: all NJ Transit buses, ${day}${q.timeLabel ? `, ${q.timeLabel}` : ''}`,
    lead: `Across ${s.n.toLocaleString()} recorded arrivals, ${P(s.ok, s.n)}% of buses were on time, the typical bus was ${lateBy(s.median)}, and ${P(s.l10, s.n)}% were more than 10 minutes late.`,
    points: [
      ...(other && other.n ? [`On ${q.days === 0 ? 'weekends' : 'weekdays'} it's ${P(other.ok, other.n)}% on time, for comparison.`] : []),
      ...(worst && best && !q.hours ? [`Worst time: around ${H(worst.h)} (${worst.value}% on time). Best: around ${H(best.h)} (${best.value}%).`] : []),
      ...(ranked.length >= 3 ? [`Least reliable busy routes: ${ranked.slice(0, 3).map((x) => `${name(x.r)} ${Math.round(x.on)}%`).join(', ')}.`, `Most reliable: ${ranked.slice(-3).reverse().map((x) => `${name(x.r)} ${Math.round(x.on)}%`).join(', ')}.`] : []),
      'Late buses mostly fall behind on the road rather than leaving the terminal late. Ask about a hub (“Port Authority”) for the details.',
    ],
    chart: prof.length > 3 ? { data: prof, unit: '%', caption: `On time by scheduled hour, all routes, ${day}.` } : undefined,
    link: routesLink(q, S),
    method: [`All routes and stops for ${day}${q.timeLabel ? `, ${q.timeLabel}` : ''}. Route rankings only include routes with at least ${minN.toLocaleString()} arrivals.`],
  }
}

function whenAnswer(q: Query, ctx: Ctx): Answer {
  const { S } = ctx
  const f = cube(q, ctx, { noHours: true })
  const prof = hourProfile(S, f).filter((x) => x.h >= 5 && x.h <= 23 && x.n >= 150)
  if (prof.length < 3) return tooFew(q, S, prof.reduce((a, x) => a + x.n, 0))
  const worst = prof.reduce((a, x) => (x.value < a.value ? x : a)), best = prof.reduce((a, x) => (x.value > a.value ? x : a))
  const wantBest = /\b(best|most reliable|least late|punctual)\b/.test(q.text.toLowerCase())
  const sw = S.summary({ ...f, hours: [worst.h, worst.h] }), sb = S.summary({ ...f, hours: [best.h, best.h] })
  for (const x of prof) x.hi = x.h === (wantBest ? best.h : worst.h)
  const w = `Worst around ${H(worst.h)}: ${worst.value}% on time, typically ${lateBy(sw.median)}, 9 in 10 within ${Math.ceil(sw.p90)} min.`
  const b = `Best around ${H(best.h)}: ${best.value}% on time, typically ${lateBy(sb.median)}.`
  return {
    kind: 'answer', understood: [], title: `When: ${scopeText(q, S, { noHours: true })}`,
    lead: wantBest ? `${b} ${w}` : `${w} ${b}`,
    points: [`Hours with fewer than 150 recorded arrivals, and 12–5 AM, are left out.`],
    chart: { data: prof, unit: '%', caption: `On time by scheduled hour: ${scopeText(q, S, { noHours: true })}.` },
    link: routesLink({ ...q, hours: [worst.h, worst.h] }, S),
    method: [`Grouped ${prof.reduce((a, x) => a + x.n, 0).toLocaleString()} arrivals by scheduled hour and compared the on-time share.`],
  }
}

function rankAnswer(q: Query, ctx: Ctx): Answer {
  const { S } = ctx
  const worst = q.intent === 'worst'
  const wantsStops = /\bstops?\b/.test(q.text.toLowerCase())
  if (q.routes.length === 1 && wantsStops) return whereAnswer(q, ctx)
  const f = cube(q, ctx, { noRoute: true })
  const g = wantsStops && !q.stops ? S.byStop(f) : S.byRoute(f)
  const size = g.n.length
  let total = 0
  for (let i = 0; i < size; i++) total += g.n[i]
  const minN = Math.max(wantsStops ? 300 : 500, Math.round(total * (q.hub || q.stops ? 0.01 : 0.001)))
  const rows: { i: number; on: number; l10: number; n: number; avg: number }[] = []
  for (let i = 0; i < size; i++) if (g.n[i] >= minN) rows.push({ i, n: g.n[i], on: (100 * g.ok[i]) / g.n[i], l10: (100 * g.l10[i]) / g.n[i], avg: g.sum[i] / g.n[i] / 60 })
  if (rows.length < 2) return tooFew(q, S, total)
  rows.sort((a, b) => (worst ? a.on - b.on : b.on - a.on))
  const name = (i: number) => (wantsStops && !q.stops ? S.stopLabel[i] : `${S.routes[i].short} ${S.routes[i].long ? '· ' + S.routes[i].long : ''}`)
  const scope = scopeText(q, S, { noRoute: true })

  // "Is the 119 the worst?": where one route ranks.
  if (q.routes.length === 1 && !wantsStops) {
    const r = q.routes[0], pos = rows.findIndex((x) => x.i === r)
    const self = rows[pos]
    if (!self) return summaryAnswer(q, ctx)
    const fromWorst = worst ? pos + 1 : rows.length - pos
    return {
      kind: 'answer', understood: [], title: `How route ${S.routes[r].short} ranks: ${scope}`,
      lead: `Route ${S.routes[r].short} is ${Math.round(self.on)}% on time, ${ordinal(fromWorst)} worst of ${rows.length} busy routes (1st = least reliable).`,
      points: [`The least reliable is route ${S.routes[rows[worst ? 0 : rows.length - 1].i].short} at ${Math.round(rows[worst ? 0 : rows.length - 1].on)}%; the most reliable is ${S.routes[rows[worst ? rows.length - 1 : 0].i].short} at ${Math.round(rows[worst ? rows.length - 1 : 0].on)}%.`],
      link: routesLink(q, S),
      method: [`Ranked every route with at least ${minN.toLocaleString()} arrivals in this scope by on-time share.`],
    }
  }

  const top = rows.slice(0, 5)
  return {
    kind: 'answer', understood: [], title: `${worst ? 'Least' : 'Most'} reliable ${wantsStops && !q.stops ? 'stops' : 'routes'}: ${scope}`,
    lead: `${worst ? 'Least' : 'Most'} reliable: ${name(top[0].i).trim()}, ${Math.round(top[0].on)}% on time${top[1] ? `, then ${name(top[1].i).split(' ·')[0]} (${Math.round(top[1].on)}%)` : ''}.`,
    table: { head: [wantsStops && !q.stops ? 'Stop' : 'Route', 'On time', 'More than 10 min late', 'Average delay', 'Arrivals'], rows: top.map((x) => [name(x.i).trim(), `${Math.round(x.on)}%`, `${Math.round(x.l10)}%`, `${x.avg.toFixed(1)} min`, x.n.toLocaleString()]) },
    link: q.hub ? { to: `/hubs?tab=plan&hub=${q.hub}&dir=${q.dir ?? 'leave'}&days=${q.days === 1 ? 'weekend' : 'weekday'}&hour=${q.hour ?? 17}`, label: `Open ${HUB_NAME[q.hub]} in Plan my trip` } : routesLink({ ...q, routes: [] }, S),
    method: [`Ranked ${rows.length} ${wantsStops && !q.stops ? 'stops' : 'routes'} with at least ${minN.toLocaleString()} arrivals in this scope by on-time share. Smaller ones are left out so a handful of buses can’t top the list.`],
  }
}
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`

function stopsOnRoute(q: Query, ctx: Ctx): Answer {
  const { S } = ctx
  const r = q.routes[0], rt = S.routes[r]
  const f = cube(q, ctx)
  const g = S.byStop(f)
  let total = 0
  for (let i = 0; i < g.n.length; i++) total += g.n[i]
  const minN = Math.max(100, Math.round(total * 0.01))
  const rows: { s: number; on: number; l10: number; n: number }[] = []
  for (let s = 0; s < g.n.length; s++) if (g.n[s] >= minN) rows.push({ s, n: g.n[s], on: (100 * g.ok[s]) / g.n[s], l10: (100 * g.l10[s]) / g.n[s] })
  if (rows.length < 2) return tooFew(q, S, total)
  const worst = !/\b(best|most reliable)\b/.test(q.text.toLowerCase())
  rows.sort((a, b) => (worst ? a.on - b.on : b.on - a.on))
  const top = rows.slice(0, 6)
  return {
    kind: 'answer', understood: [], title: `${worst ? 'Least' : 'Most'} reliable stops on route ${rt.short}: ${scopeText(q, S, { noRoute: true }).replace('All routes, ', '')}`,
    lead: `${worst ? 'Least' : 'Most'} reliable: ${S.stopLabel[top[0].s]}, ${Math.round(top[0].on)}% on time${top[1] ? `, then ${S.stopLabel[top[1].s]} (${Math.round(top[1].on)}%)` : ''}.`,
    points: ['Stops near the end of a route are usually the least reliable: delay adds up along the way. Ask “where does the ' + rt.short + ' lose time?” to see where it builds.'],
    table: { head: ['Stop', 'On time', 'More than 10 min late', 'Arrivals'], rows: top.map((x) => [S.stopLabel[x.s], `${Math.round(x.on)}%`, `${Math.round(x.l10)}%`, x.n.toLocaleString()]) },
    link: { to: `/routes?${new URLSearchParams({ route: rt.id, stop: S.stops.id[top[0].s], ...(q.days != null ? { days: q.days === 0 ? 'weekday' : 'weekend' } : {}), ...(q.hours ? { hours: `${q.hours[0]}-${q.hours[1]}` } : {}) })}`, label: 'Open that stop on All routes' },
    method: [`Ranked ${rows.length} stops on route ${rt.short} with at least ${minN} arrivals by on-time share.`],
  }
}

function whereAnswer(q: Query, ctx: Ctx): Answer {
  const { S } = ctx
  if (q.routes.length === 1 && /\bstops?\b/.test(q.text.toLowerCase())) return stopsOnRoute(q, ctx)
  if (q.routes.length !== 1) {
    // No route: worst stops in the scope.
    return rankAnswer({ ...q, intent: 'worst', text: q.text + ' stops' }, ctx)
  }
  const r = q.routes[0], rt = S.routes[r]
  const daytype = q.days ?? 0
  let best: any = null
  for (const dir of [0, 1]) {
    const list = S.routeStopList(r, dir)
    if (list.length < 8) continue
    const g = S.groupBins({ daytype, route: r, dir, hours: q.hours }, S.nStops, (i: number) => S.S[i])
    const busiest = Math.max(0, ...list.map((p: any) => g.n[p.s]))
    const pts = list.filter((p: any) => g.n[p.s] >= Math.max(15, 0.25 * busiest)).map((p: any) => ({ ...p, med: quantileFromBins(g.bins, 0.5, p.s * S.NB) }))
    for (let i = 0, j = 0; i < pts.length; i++) {
      while (j < pts.length && pts[j].dist - pts[i].dist < 3) j++
      if (j >= pts.length) break
      const gain = pts[j].med - pts[i].med
      if (!best || gain > best.gain) best = { dir, from: pts[i], to: pts[j], gain, pts }
    }
  }
  if (!best) return summaryAnswer(q, ctx)
  const toward = S.stopLabel[S.routeStopList(r, best.dir).at(-1).s]
  const d0 = Math.floor(best.from.dist * 10) / 10, d1 = Math.ceil(best.to.dist * 10) / 10
  const chart = best.pts.map((p: any) => ({ label: `${p.dist.toFixed(1)} mi · ${S.stopLabel[p.s]}`, x: Math.round(p.dist * 100) / 100, value: Math.round(p.med * 10) / 10 }))
  return {
    kind: 'answer', understood: [], title: `Where route ${rt.short} loses time (toward ${toward})`,
    lead: `The typical bus goes from ${lateBy(best.from.med)} at ${S.stopLabel[best.from.s]} to ${lateBy(best.to.med)} at ${S.stopLabel[best.to.s]}, just ${(best.to.dist - best.from.dist).toFixed(1)} miles later.`,
    points: [`That is the ~3-mile stretch where the typical delay rises most, ${daytype === 0 ? 'weekdays' : 'weekends'}${q.timeLabel ? `, ${q.timeLabel}` : ''}.`, `By the last stop the typical bus is ${lateBy(best.pts.at(-1).med)}.`],
    chart: { data: chart, unit: 'min', xUnit: 'mi', band: [best.from.dist, best.to.dist], caption: `Typical delay along route ${rt.short} toward ${toward}, by miles from the first stop. The stretch is shaded.` },
    link: { to: `/routes?${new URLSearchParams({ route: rt.id, dir: String(best.dir), stretch: `${d0}-${d1}`, days: daytype === 0 ? 'weekday' : 'weekend', ...(q.hours ? { hours: `${q.hours[0]}-${q.hours[1]}` } : {}) })}`, label: 'Open this stretch on All routes' },
    method: ['For each direction, took the median delay at every stop most trips serve, then found the ~3-mile window where it climbs the most.'],
  }
}

function weekendAnswer(q: Query, ctx: Ctx): Answer {
  const { S } = ctx
  const f = cube(q, ctx, { noDays: true })
  const a = S.summary({ ...f, daytype: 0 }), b = S.summary({ ...f, daytype: 1 })
  if (a.n < MIN_N || b.n < MIN_N) return tooFew(q, S, Math.min(a.n, b.n))
  const points: string[] = [`More than 10 min late: ${P(a.l10, a.n)}% on weekdays, ${P(b.l10, b.n)}% on weekends.`]
  if (q.hub && ctx.hubs) {
    const pm = ctx.hubs.summary.find((r: any) => r.hub === HUB_NAME[q.hub!] && r.period === 'PM')
    if (pm) points.push(`Late buses leaving ${HUB_NAME[q.hub]} in the evening rush that were already late at the gate: ${Math.round(pm.carried_after_weekday)}% on weekdays, ${Math.round(pm.carried_after_weekend)}% on weekends.`)
    if (q.hub === 'pabt' && ctx.slack) {
      const d = (x: string) => ctx.slack.by_day.find((r: any) => r.period === 'PM' && r.days === x)
      if (d('weekday') && d('weekend')) points.push(`Why, at Port Authority: weekend layovers aren’t shorter (${d('weekend').median_layover_min} vs ${d('weekday').median_layover_min} min), but inbound buses arrive later and use them up more often (${Math.round(d('weekend').no_slack_pct)}% vs ${Math.round(d('weekday').no_slack_pct)}% of turns).`)
    }
  }
  return {
    kind: 'answer', understood: [], title: `Weekdays vs weekends: ${scopeText(q, S, { noDays: true })}`,
    lead: `Weekdays: ${P(a.ok, a.n)}% on time, typically ${lateBy(a.median)}. Weekends: ${P(b.ok, b.n)}% on time, typically ${lateBy(b.median)}.`,
    points,
    table: { head: ['', 'On time', 'Typical', '9 in 10 within', 'Arrivals'], rows: [['Weekdays', `${P(a.ok, a.n)}%`, lateBy(a.median), `${Math.ceil(a.p90)} min`, a.n.toLocaleString()], ['Weekends', `${P(b.ok, b.n)}%`, lateBy(b.median), `${Math.ceil(b.p90)} min`, b.n.toLocaleString()]] },
    link: q.hub ? { to: `/hubs?tab=carried&hub=${q.hub}`, label: 'Open the hub analysis' } : routesLink(q, S),
    method: [`Same routes, stops and hours, split by weekday and weekend: ${a.n.toLocaleString()} and ${b.n.toLocaleString()} arrivals.`],
  }
}

function compareAnswer(q: Query, ctx: Ctx): Answer {
  const { S } = ctx
  const rows = q.routes.slice(0, 6).map((r) => ({ r, s: S.summary({ ...cube({ ...q, routes: [r] }, ctx) }) })).filter((x) => x.s.n >= MIN_N)
  if (rows.length < 2) return tooFew(q, S, rows[0]?.s.n ?? 0)
  const sorted = [...rows].sort((a, b) => b.s.ok / b.s.n - a.s.ok / a.s.n)
  const [a, b] = sorted
  return {
    kind: 'answer', understood: [], title: `Comparing routes: ${scopeText(q, S, { noRoute: true }).replace('All routes, ', '')}`,
    lead: `Route ${S.routes[a.r].short} is the more reliable: ${P(a.s.ok, a.s.n)}% on time against ${P(b.s.ok, b.s.n)}% for route ${S.routes[b.r].short}.`,
    table: { head: ['Route', 'On time', 'Typical', '9 in 10 within', 'More than 10 min late', 'Arrivals'], rows: sorted.map(({ r, s }) => [`${S.routes[r].short} · ${S.routes[r].long}`, `${P(s.ok, s.n)}%`, lateBy(s.median), `${Math.ceil(s.p90)} min`, `${P(s.l10, s.n)}%`, s.n.toLocaleString()]) },
    link: routesLink({ ...q, routes: [a.r] }, S),
    method: ['Same days, hours and place for each route; only routes with at least 200 arrivals are compared.'],
  }
}

function bufferAnswer(q: Query, ctx: Ctx): Answer {
  const { S, hubMode } = ctx
  const days = q.days === 1 ? 'weekend' : 'weekday'
  const hour = q.hour ?? (q.hours ? Math.round((q.hours[0] + q.hours[1]) / 2) : 17)
  if (q.hub && hubMode && q.routes.length === 0) {
    const dir = q.dir ?? 'leave'
    const rows = hubMode.hist[q.hub]?.[dir]?.[days] as number[][] | undefined
    if (rows) {
      const lo = hubMode.bins.lo
      let hrs = [hour], s = stats(rows[hour] ?? [], lo)
      if (s.n < 30) { hrs = [hour - 1, hour, hour + 1].filter((h) => h >= 0 && h < 24); s = stats(sumHours(rows, hrs), lo) }
      if (s.n >= 30) {
        const early = Math.max(0, Math.ceil(-s.p05)), buf = Math.max(0, Math.ceil(s.p90))
        const prof = rows.map((h, hr) => ({ hr, ...stats(h, lo) })).filter((x) => x.n >= 30)
        const name = HUB_NAME[q.hub]
        return {
          kind: 'answer', understood: [], title: `${dir === 'leave' ? 'Leaving' : 'Arriving at'} ${name}, ${days}s, around ${H(hour)}`,
          lead: dir === 'leave'
            ? `Be at the stop ${early === 0 ? 'by the timetable time' : `${early} min before the timetable time`}: that catches 19 in 20 buses, since ${Math.round(s.early)}% left more than a minute early. The typical bus left ${lateBy(s.p50)}.`
            : `Buses due at ${name} around ${H(hour)} arrived typically ${lateBy(s.p50)}. To be there on time 9 times in 10, take a bus scheduled to arrive ${buf} min before you need to be there.`,
          points: [`${Math.round(s.onTime)}% were on time; 1 in 10 was more than ${Math.ceil(s.p90)} min late.`, `Based on ${s.n.toLocaleString()} buses${hrs.length > 1 ? ` (${span(hrs[0], hrs.at(-1)!)}, widened because the single hour had few buses)` : ''}.`],
          chart: { data: prof.map((x) => ({ label: H(x.hr).replace(' ', ''), value: Math.round(x.p90), hi: hrs.includes(x.hr) })), unit: 'min', caption: `9 in 10 buses ${dir === 'leave' ? 'left' : 'arrived'} within this many minutes of the timetable, by hour.` },
          link: { to: `/hubs?tab=plan&hub=${q.hub}&dir=${dir}&days=${days}&hour=${hour}`, label: 'Open Plan my trip' },
          method: [`From every bus the feed recorded ${dir === 'leave' ? 'leaving' : 'arriving at'} ${name}: the 5th percentile sets “be at the stop by”, the 90th sets the buffer.`],
        }
      }
    }
  }
  if (q.routes.length === 1 || q.stops) {
    const f = cube({ ...q, hours: q.hours ?? [hour, hour], days: q.days ?? 0 }, ctx)
    const s = S.summary(f)
    if (s.n < MIN_N) return tooFew(q, S, s.n)
    const p05 = quantileFromBins(s.bins, 0.05)
    const early = Math.max(0, Math.ceil(-p05)), buf = Math.max(0, Math.ceil(s.p90))
    const scope = scopeText({ ...q, hours: q.hours ?? [hour, hour], timeLabel: q.timeLabel ?? `around ${H(hour)}`, days: q.days ?? 0 }, S)
    return {
      kind: 'answer', understood: [], title: `Planning: ${scope}`,
      lead: `Be at the stop ${early === 0 ? 'by the timetable time' : `about ${early} min early`}, and allow a buffer of ${buf} min: 9 in 10 buses were within that of the timetable.`,
      points: [`The typical bus was ${lateBy(s.median)}; ${P(s.ok, s.n)}% were on time.`, 'For one stop, name it (“at Kennedy Blvd and Sip Ave”) to narrow this down.'],
      link: routesLink({ ...q, hours: q.hours ?? [hour, hour] }, S),
      method: [`${s.n.toLocaleString()} arrivals. Delay bins are a few minutes wide, so “be early by” is approximate.`],
    }
  }
  return {
    kind: 'cant', title: 'Which bus or hub?', understood: [], method: [],
    lead: 'I need a hub or a route to plan around. For example: “How early should I be at Port Authority at 5 PM?” or “Buffer for the 119 at 8 AM”.',
    findOut: ['Plan my trip on the Hubs page does this for the five hubs, any hour.'],
  }
}

function carriedAnswer(q: Query, ctx: Ctx): Answer {
  const hubs = ctx.hubs
  if (!hubs) return summaryAnswer(q, ctx)
  const per = q.hours ? (q.hours[1] <= 11 ? 'AM' : 'PM') : null
  const read = (p: number, n: number) => (n < 50 ? 'too few to read' : p > 52.5 ? 'carried out of the terminal' : p >= 47.5 ? 'about half and half' : 'built up on the road')
  if (!q.hub) {
    const rows = hubs.summary.filter((r: any) => !per || r.period === per)
    return {
      kind: 'answer', understood: [], title: 'Late from the terminal, or on the road? All five hubs',
      lead: 'Mostly on the road. Mornings are built up everywhere; evenings at the New Jersey hubs too. Port Authority’s evening is the closest to half.',
      table: { head: ['Hub', 'Rush', 'Already late at the gate', 'Reading'], rows: rows.map((r: any) => [r.hub, r.period === 'AM' ? 'Morning' : 'Evening', `${Math.round(r.carried_after)}%`, read(r.carried_after, r.late_after)]) },
      link: { to: '/hubs?tab=carried', label: 'Open the hub analysis' },
      method: ['Of rush-hour trips starting at a hub that ended more than 5 min late, the share already more than 5 min late at the first stop. Measured at the terminal from Nov 20.'],
    }
  }
  const name = HUB_NAME[q.hub]
  const rows = hubs.summary.filter((r: any) => r.hub === name && (!per || r.period === per))
  const pm = rows.find((r: any) => r.period === 'PM'), am = rows.find((r: any) => r.period === 'AM')
  const lead = [pm && `Evening rush: ${Math.round(pm.carried_after)}% of late buses were already late leaving the gate, ${read(pm.carried_after, pm.late_after)}.`, am && `Morning rush: ${Math.round(am.carried_after)}%, ${read(am.carried_after, am.late_after)}.`].filter(Boolean).join(' ')
  const points = rows.map((r: any) => `${r.period === 'AM' ? 'Morning' : 'Evening'}: weekdays ${Math.round(r.carried_after_weekday)}%, weekends ${Math.round(r.carried_after_weekend)}% (${r.late_after.toLocaleString()} late trips).`)
  if (q.hub === 'pabt' && ctx.hubs.jch) points.push('A terminal resets lateness: a bus that reaches Port Authority late usually leaves on time on its next trip, while one that enters Jersey City Heights late leaves it late almost every time.')
  return {
    kind: 'answer', understood: [], title: `${name}: late from the terminal, or on the road?`, lead, points,
    link: { to: `/hubs?tab=carried&hub=${q.hub}`, label: 'Open the hub analysis' },
    method: ['Of rush-hour trips starting at the hub that ended more than 5 min late, the share already more than 5 min late at the first stop. Above 52.5% reads as carried; below 47.5% as built up. From Nov 20, when the feed began reporting the terminal itself.'],
  }
}

function personalAnswer(q: Query, ctx: Ctx): Answer {
  const { S, personal } = ctx
  const mine = (personal?.routes ?? []) as any[]
  const short = q.routes.length ? String(S.routes[q.routes[0]].short) : null
  const r = short ? mine.find((x) => x.key.toLowerCase() === short.toLowerCase()) : null
  const list = mine.filter((x) => !x.variant).map((x) => x.key).join(', ')
  const what = { crowd: 'Crowding', breakdown: 'Breakdowns and the wait for the next bus', fare: 'Fares', handling: 'Whether late buses catch up' }[q.intent as 'crowd'] ?? ''
  if (short && !r) return {
    kind: 'cant', title: `${what}: only built for my routes`, understood: [], method: [],
    lead: `I don’t know for route ${short}. ${what} was worked out only for the routes on the Independent Analysis page (${list}).`,
    findOut: [`Add route ${short} to the list in scripts/build_personal.py and rerun it: the same tables would be built for it from the recorded data.`, 'Reliability by hour, stop and day is available for every route: ask “how late is the ' + short + '?”'],
  }
  const link = (k: string, card: string) => ({ to: `/personal?route=${k}${q.days === 1 ? '&days=weekend' : ''}`, label: `Open route ${k} on Independent Analysis${card ? ` (${card})` : ''}` })
  const days = q.days === 1 ? 'weekend' : 'weekday'
  const method = ['From the route tables built for the Independent Analysis page.']

  if (q.intent === 'crowd') {
    const pick = r ? [r] : mine.filter((x) => !x.variant)
    const best = pick.map((x) => ({ x, rows: x.crowding.filter((c: any) => c.days === days && c.pings >= 200 && c.h >= 5 && c.h <= 22) })).filter((x) => x.rows.length)
    if (!best.length) return summaryAnswer(q, ctx)
    if (r) {
      const rows = best[0].rows, top = [...rows].sort((a: any, b: any) => b.full_pct - a.full_pct).slice(0, 3)
      const at = q.hour != null ? rows.find((c: any) => c.h === q.hour) : null
      return {
        kind: 'answer', understood: [], title: `When route ${r.key} is most crowded, ${days}s`,
        lead: at ? `Around ${H(at.h)}, route ${r.key} reported itself full ${at.full_pct.toFixed(1)}% of the time. Its fullest hour is ${H(top[0].h)} (${top[0].full_pct.toFixed(1)}%).` : `Route ${r.key} is fullest around ${top.map((c: any) => `${H(c.h)} (${c.full_pct.toFixed(1)}%)`).join(', ')}.`,
        points: [r.crowding_by_direction?.[0] ? `Fuller direction in the weekday rush: ${r.crowding_by_direction[0].headsign.replace(/^\S+\s/, '')} (${r.crowding_by_direction[0].full_pct.toFixed(1)}%).` : '', 'The feed only says “full” or “seats available”, so this is how often a bus was full, not a passenger count.'].filter(Boolean),
        chart: { data: rows.map((c: any) => ({ label: H(c.h).replace(' ', ''), value: Math.round(c.full_pct * 10) / 10, hi: q.hour != null ? c.h === q.hour : c.h === top[0].h })), unit: '%', caption: 'Share of the time the bus reported itself full, by hour.' },
        link: link(r.key, 'crowding'), method,
      }
    }
    const ranked = best.map(({ x, rows }) => ({ x, top: rows.reduce((a: any, b: any) => (b.full_pct > a.full_pct ? b : a)) })).sort((a, b) => b.top.full_pct - a.top.full_pct)
    return {
      kind: 'answer', understood: [], title: `Crowding on my routes, ${days}s`,
      lead: `Route ${ranked[0].x.key} fills up most: full ${ranked[0].top.full_pct.toFixed(1)}% of the time around ${H(ranked[0].top.h)}.`,
      table: { head: ['Route', 'Fullest hour', 'Full'], rows: ranked.map(({ x, top }) => [x.label, H(top.h), `${top.full_pct.toFixed(1)}%`]) },
      link: link(ranked[0].x.key, 'crowding'), method,
    }
  }
  if (q.intent === 'breakdown') {
    const pick = (r ? [r] : mine.filter((x) => !x.variant)).filter((x) => x.vanished)
    if (r) {
      const v = r.vanished
      return {
        kind: 'answer', understood: [], title: `If route ${r.key} breaks down`,
        lead: v.trips ? `When a route ${r.key} bus stopped reporting mid-route, the next one came a median of ${v.median_wait_min} min later; 9 in 10 within ${v.p90_wait_min} min.` : `No route ${r.key} buses vanished mid-route in this period.`,
        points: [`Normally a bus comes every ${r.daytime_headway_min ?? '?'} min in the daytime.`, `${v.trips} of ${v.of_runs.toLocaleString()} trips vanished (stopped reporting with 5+ stops left): a breakdown, a mid-route cancellation, or lost tracking.`, ...(v.trips < 10 ? ['Only a handful of cases, so treat this as rough.'] : [])],
        link: link(r.key, 'breakdowns'), method,
      }
    }
    return {
      kind: 'answer', understood: [], title: 'If my bus breaks down: wait for the next one',
      lead: 'Median wait for the next bus of the same route, after one stopped reporting mid-route:',
      table: { head: ['Route', 'Vanished', 'Next bus, typically', '9 in 10 within', 'Normally every'], rows: pick.map((x) => [x.label, `${x.vanished.trips} of ${x.vanished.of_runs.toLocaleString()}`, x.vanished.median_wait_min != null ? `${x.vanished.median_wait_min} min` : '–', x.vanished.p90_wait_min != null ? `${x.vanished.p90_wait_min} min` : '–', `${x.daytime_headway_min ?? '?'} min`]) },
      link: link(pick[0].key, 'breakdowns'), method,
    }
  }
  if (q.intent === 'handling') {
    const pick = (r ? [r] : mine.filter((x) => !x.variant)).filter((x) => x.handling)
    if (r && r.handling) {
      const h = r.handling
      return {
        kind: 'answer', understood: [], title: `Does a late route ${r.key} bus catch up?`,
        lead: `Rarely. Of buses that started more than 5 min late, ${Math.round(h.late_start_ended_on_time_pct)}% ended on time and ${Math.round(h.late_start_got_worse_pct)}% got later still.`,
        points: [h.next_late_after_late_pct != null ? `After a late trip, the same bus’s next trip was late ${Math.round(h.next_late_after_late_pct)}% of the time, against ${Math.round(h.next_late_after_on_time_pct)}% after an on-time trip.` : '', `${Math.round(h.left_early_pct)}% of trips left a stop early somewhere along the way.`].filter(Boolean),
        link: link(r.key, 'how delays are handled'), method,
      }
    }
    return {
      kind: 'answer', understood: [], title: 'Do late buses catch up? My routes',
      lead: 'Mostly not: a bus that starts late usually ends late.',
      table: { head: ['Route', 'Late starts that ended on time', 'Next trip late, after a late trip', 'after an on-time trip'], rows: pick.map((x) => [x.label, `${Math.round(x.handling.late_start_ended_on_time_pct)}%`, x.handling.next_late_after_late_pct != null ? `${Math.round(x.handling.next_late_after_late_pct)}%` : '–', x.handling.next_late_after_on_time_pct != null ? `${Math.round(x.handling.next_late_after_on_time_pct)}%` : '–']) },
      link: link(pick[0].key, ''), method,
    }
  }
  // Fares.
  const ft = personal?.fare_tables
  const fr = r ? (r.fares ?? mine.find((y) => y.key === r.route)?.fares) : null
  if (r && fr && ft) {
    const table = fr.table?.includes('interstate') ? 'interstate' : 'intrastate'
    const price = ft[table].zones.find((z: any) => z.zones === fr.end_to_end_zones)
    return {
      kind: 'answer', understood: [], title: `Fare for route ${r.key}`,
      lead: price ? `The whole route is ${fr.end_to_end_zones} zone${fr.end_to_end_zones > 1 ? 's' : ''}: $${price.adult.toFixed(2)} one way (reduced $${price.reduced.toFixed(2)}, monthly pass $${price.monthly.toFixed(0)}).` : `Route ${r.key} fares depend on the zones you ride.`,
      points: ['Shorter rides cost less: the fare depends on how many zones you cross.', ...(fr.zones?.length ? [`Zones: ${fr.zones.map((z: any) => `${z.zone} ${z.area}`).join(' · ')}.`] : []), `Fares effective ${personal.fare_effective}, from NJ Transit’s published tables.`],
      link: link(r.key, 'fare calculator'), method: ['From the fare tables and zone lists on the Independent Analysis page.'],
    }
  }
  return {
    kind: 'cant', title: 'Fares: name one of my routes', understood: [], method: [],
    lead: `I have fare zones for the routes on the Independent Analysis page (${list}). Ask “fare for the 119”.`,
    findOut: ['For other routes, NJ Transit’s fare tables and each route’s timetable list the zones; adding the route to scripts/build_personal.py would bring it in.'],
  }
}

function cancelAnswer(q: Query, ctx: Ctx, period: string): Answer {
  const { S } = ctx
  let cx = S.alerts.filter((a: any) => a.cat === 'cancellation')
  if (q.routes.length) cx = cx.filter((a: any) => a.routes.some((r: number) => q.routes.includes(r)))
  if (q.days != null) cx = cx.filter((a: any) => ([0, 6].includes(dow(a.when)) ? 1 : 0) === q.days)
  if (q.hours) cx = cx.filter((a: any) => +a.when.slice(11, 13) >= q.hours![0] && +a.when.slice(11, 13) <= q.hours![1])
  const causes = new Map<string, number>()
  for (const a of cx) causes.set(a.cause || 'no reason given', (causes.get(a.cause || 'no reason given') ?? 0) + 1)
  const topCauses = [...causes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3)
  const byHour = new Array(24).fill(0)
  for (const a of cx) byHour[+a.when.slice(11, 13)]++
  const chart = byHour.map((v, h) => ({ label: H(h).replace(' ', ''), value: v, hi: q.hours ? h >= q.hours[0] && h <= q.hours[1] : false }))
  const scope = `${q.routes.length ? `route ${q.routes.map((r) => S.routes[r].short).join(', ')}` : 'all routes'}${q.days != null ? (q.days === 0 ? ', weekdays' : ', weekends') : ''}${q.timeLabel ? `, ${q.timeLabel}` : ''}`
  if (!cx.length) return {
    kind: 'answer', understood: [], title: `Cancellations: ${scope}`, lead: `NJ Transit announced no cancelled trips for ${scope} between ${period}.`,
    method: ['Counted service alerts that announced a cancelled trip.'],
  }
  const points = topCauses.length ? [`Most cited: ${topCauses.map(([c, n]) => `${c} (${n})`).join(', ')}.`] : []
  let table: Answer['table']
  if (!q.routes.length) {
    const by = new Map<number, number>()
    for (const a of cx) for (const r of a.routes) by.set(r, (by.get(r) ?? 0) + 1)
    const ranked = [...by.entries()].map(([r, c]) => ({ r, c, rate: c / (S.routes[r].trips + c) })).filter((x) => S.routes[x.r].trips >= 30).sort((a, b) => b.c - a.c).slice(0, 6)
    table = { head: ['Route', 'Cancelled trips announced', 'About 1 in'], rows: ranked.map((x) => [`${S.routes[x.r].short} · ${S.routes[x.r].long}`, x.c, Math.round(1 / x.rate)]) }
  } else {
    const recent = [...cx].sort((a: any, b: any) => (a.when < b.when ? 1 : -1)).slice(0, 5)
    table = { head: ['When', 'Alert'], rows: recent.map((a: any) => [a.when.replace('T', ' '), a.text]) }
  }
  return {
    kind: 'answer', understood: [], title: `Cancellations: ${scope}`,
    lead: `NJ Transit announced ${cx.length.toLocaleString()} cancelled trip${cx.length > 1 ? 's' : ''} for ${scope} between ${period}.`,
    points, table,
    chart: { data: chart, unit: 'trips' as const, caption: 'Cancelled trips by scheduled hour.' },
    link: { to: `/routes?${new URLSearchParams({ ...(q.routes.length === 1 ? { route: S.routes[q.routes[0]].id } : {}), ...(q.days != null ? { days: q.days === 0 ? 'weekday' : 'weekend' } : {}) })}`, label: 'Open Disruptions on All routes' },
    method: ['Counted NJ Transit service alerts that announced a cancelled trip. Cancellations NJ Transit didn’t announce can’t be counted.'],
  }
}

function whyAnswer(q: Query, ctx: Ctx, period: string): Answer {
  if (q.hub) return carriedAnswer(q, ctx)
  if (/\bcancel/.test(q.text.toLowerCase())) return cancelAnswer(q, ctx, period)
  const { S } = ctx
  const alerts = S.alerts.filter((a: any) => a.cause && (!q.routes.length || a.routes.some((r: number) => q.routes.includes(r))))
  const causes = new Map<string, number>()
  for (const a of alerts) causes.set(a.cause, (causes.get(a.cause) ?? 0) + 1)
  const top = [...causes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
  const where = q.routes.length === 1 ? whereAnswer(q, ctx) : null
  return {
    kind: 'answer', understood: [], title: `Why ${q.routes.length ? `route ${S.routes[q.routes[0]].short} runs late` : 'buses run late'}: what the data can and can’t say`,
    lead: `The feed doesn’t record causes for ordinary delays. What it does show: ${where ? where.lead.charAt(0).toLowerCase() + where.lead.slice(1) : 'delay mostly builds up on the road, not at the terminal, and the evening rush is the least reliable time.'}`,
    points: [top.length ? `When NJ Transit posted an alert with a reason, the most common were: ${top.map(([c, n]) => `${c} (${n})`).join(', ')}.` : 'NJ Transit posted no alerts with a reason for this route.', 'To find out more I would join traffic data (for example travel times on the roads the route uses) and see whether the slow stretches line up with congestion.'],
    chart: where?.chart, link: where?.link ?? { to: '/hubs?tab=carried', label: 'Open the hub analysis' },
    method: ['Causes come only from NJ Transit service alerts; most delays have no alert.'],
  }
}

export const SUGGESTIONS = [
  'How late is the 119 in the evening rush?',
  'How early should I be at Port Authority at 5 PM?',
  'When is the 126 worst?',
  'Where does the 87 lose time?',
  'Worst routes at Journal Square on weekdays',
  'Are weekends different at Port Authority?',
  'Compare 87 and 119',
  'When is the 88 most crowded?',
  'Which routes get cancelled most?',
  'Does bad weather make buses late?',
]
