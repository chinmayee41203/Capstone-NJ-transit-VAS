// Runs every question in pool.json through the Ask page's reader and answerer and reports misses.
// In the dev server's browser console:  (await import('/ask-test/check.js')).run()
export async function run() {
  const { loadData } = await import('/src/viz/data.js')
  const ask = await import('/src/lib/ask.ts?t=' + Date.now())
  const S = await loadData('./data/')
  const j = (u) => fetch(u).then((r) => r.json())
  const ctx = { S, hubMode: await j('./data/hub_mode.json'), hubs: await j('./data/hubs.json'), personal: await j('./data/personal.json'), slack: await j('./data/hub_slack.json') }
  const pool = await j('/ask-test/pool.json?t=' + Date.now())
  const fails = []
  for (const it of pool) {
    const p = ask.parse(it.q, S)
    const why = []
    if (p.intent !== it.intent && !it.alt.includes(p.intent)) why.push(`intent ${p.intent} (want ${it.intent})`)
    const got = p.routes.map((r) => String(S.routes[r].short)).sort().join(',')
    if (got !== [...it.routes].sort().join(',') && p.intent !== 'cant' && it.intent !== 'unknown') why.push(`routes [${got}] (want [${it.routes}])`)
    if (it.hub && p.hub !== it.hub) why.push(`hub ${p.hub} (want ${it.hub})`)
    if (it.days != null && p.days !== it.days) why.push(`days ${p.days} (want ${it.days})`)
    if (it.hours && String(p.hours) !== String(it.hours)) why.push(`hours ${p.hours} (want ${it.hours})`)
    try { const a = ask.answer(p, ctx); if (!a.lead) why.push('empty answer') } catch (e) { why.push('crash: ' + e.message) }
    if (why.length) fails.push({ q: it.q, why: why.join('; ') })
  }
  return { total: pool.length, passed: pool.length - fails.length, fails }
}
