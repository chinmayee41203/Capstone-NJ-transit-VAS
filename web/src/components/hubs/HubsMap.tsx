// Opening view of the Hubs page: the five hubs on a map, each with a labelled point,
// and the same five on the side with their evening-rush answer. Clicking either picks the hub.
import { useEffect, useRef, useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { basemapStyle } from '@/lib/basemap'

// Terminal locations, the same points scripts/carried_by_window.py measures from.
export const HUB_POINTS: Record<string, { name: string; lat: number; lon: number }> = {
  pabt: { name: 'Port Authority', lat: 40.7569, lon: -73.9906 },
  jsq: { name: 'Journal Square', lat: 40.7331, lon: -74.0629 },
  hob: { name: 'Hoboken', lat: 40.735, lon: -74.0275 },
  npk: { name: 'Newark Penn', lat: 40.7347, lon: -74.1644 },
  sec: { name: 'Secaucus', lat: 40.7612, lon: -74.0758 },
}
const LABEL_LEFT = new Set(['pabt', 'jsq']) // labels on the left: Port Authority stays on the map, Journal Square clears Hoboken

type Summary = { hub: string; period: string; late_after: number; carried_after: number; late_after_weekday: number; carried_after_weekday: number; late_after_weekend: number; carried_after_weekend: number }

function reading(p: number | null | undefined, n: number) {
  if (p == null || n < 50) return 'too few'
  return p > 52.5 ? 'carried' : p >= 47.5 ? 'about half' : 'built up'
}
const DOT: Record<string, string> = { carried: '#C2470E', 'about half': '#8A8F98', 'built up': '#1D5FC4', 'too few': '#8A8F98' }


type HubRoutes = Record<string, { leave?: { route: string }[] }>

// Route shapes for the buses leaving each hub: for every route that leaves the hub, the direction
// whose first point is closest to it (the outbound trip). Loaded once, after the map is up.
async function loadHubLines(hubRoutes: HubRoutes) {
  const [routes, lines] = await Promise.all([
    fetch('./data/routes.json').then((r) => r.json()) as Promise<{ short: string }[]>,
    fetch('./data/route_lines.geojson').then((r) => r.json()),
  ])
  const out: Record<string, any> = {}
  for (const [key, h] of Object.entries(HUB_POINTS)) {
    const want = new Set((hubRoutes[key]?.leave ?? []).map((x) => x.route))
    const best = new Map<string, { d: number; f: any }>()
    for (const f of lines.features) {
      const short = routes[f.properties.r]?.short
      if (!short || !want.has(short)) continue
      const [lon, lat] = f.geometry.coordinates[0]
      const d = (lon - h.lon) ** 2 + (lat - h.lat) ** 2
      if (!best.has(short) || d < best.get(short)!.d) best.set(short, { d, f })
    }
    out[key] = { type: 'FeatureCollection', features: [...best.values()].map((b) => b.f) }
  }
  return out
}
const EMPTY = { type: 'FeatureCollection', features: [] }

export function HubsMap({ summary, hub, onHub, hubRoutes }: { summary: Summary[]; hub: string; onHub: (key: string) => void; hubRoutes?: HubRoutes }) {
  const box = useRef<HTMLDivElement>(null)
  const markers = useRef<Record<string, HTMLElement>>({})
  const onHubRef = useRef(onHub)
  onHubRef.current = onHub
  const mapRef = useRef<any>(null)
  const homeRef = useRef<any>(null)
  const linesRef = useRef<Record<string, any> | null>(null)
  const hubRef = useRef(hub)
  hubRef.current = hub
  const [hover, setHover] = useState<string | null>(null)
  const [zoomed, setZoomed] = useState(false)
  const zoomedRef = useRef(false)
  zoomedRef.current = zoomed

  // Light highlight of the routes leaving one hub (the hovered one, else the picked one).
  const paint = (key: string | null) => {
    const src = mapRef.current?.getSource('hub-routes')
    if (src) src.setData(key && linesRef.current ? linesRef.current[key] ?? EMPTY : EMPTY)
  }
  const flyTo = (key: string) => {
    const h = HUB_POINTS[key], map = mapRef.current
    if (!h || !map) return
    map.flyTo({ center: [h.lon, h.lat], zoom: 12.3, duration: 900, essential: true })
    setZoomed(true)
  }
  const pick = (key: string) => { onHubRef.current(key); flyTo(key) }
  const pickRef = useRef(pick)
  pickRef.current = pick
  const showAll = () => { const m = mapRef.current; if (m && homeRef.current) m.fitBounds(homeRef.current, { padding: m.getContainer().clientWidth < 520 ? 28 : 70, duration: 700 }); setZoomed(false) }

  const pm = (name: string) => summary.find((s) => s.hub === name && s.period === 'PM')

  useEffect(() => {
    let map: any, obs: MutationObserver | undefined, gone = false
    ;(async () => {
      const maplibregl = (await import('maplibre-gl')).default
      await import('maplibre-gl/dist/maplibre-gl.css')
      const isDark = () => document.documentElement.classList.contains('dark')
      const style = await basemapStyle(isDark())
      if (gone || !box.current) return
      const lons = Object.values(HUB_POINTS).map((h) => h.lon), lats = Object.values(HUB_POINTS).map((h) => h.lat)
      homeRef.current = [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]]
      map = new maplibregl.Map({
        container: box.current, style, attributionControl: false, // map credit is in the site footer
        bounds: homeRef.current,
        // Phones: dots only (names are in the list below), so the map can sit closer in.
        fitBoundsOptions: { padding: box.current.clientWidth < 520 ? 28 : 70 },
        dragRotate: false, pitchWithRotate: false, cooperativeGestures: true,
      })
      map.touchZoomRotate.disableRotation()
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
      mapRef.current = map
      // The highlight layer; added again after a theme change replaces the style.
      map.on('style.load', () => {
        if (map.getSource('hub-routes')) return
        map.addSource('hub-routes', { type: 'geojson', data: EMPTY })
        map.addLayer({ id: 'hub-routes', type: 'line', source: 'hub-routes', layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': isDark() ? '#7FB2FF' : '#1D5FC4', 'line-opacity': 0.3, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.2, 13, 2.5] } })
        paint(zoomedRef.current ? hubRef.current : null)
      })
      for (const [key, h] of Object.entries(HUB_POINTS)) {
        const r = pm(h.name)
        const verdict = r ? reading(r.carried_after, r.late_after) : 'too few'
        const el = document.createElement('button')
        el.type = 'button'
        el.setAttribute('aria-label', `${h.name}: evening rush ${verdict}`)
        el.className = cn('hub-pin flex items-center gap-1.5 cursor-pointer', LABEL_LEFT.has(key) && 'flex-row-reverse')
        el.innerHTML =
          `<span class="hub-dot block size-4 rounded-full border-2 border-white shadow" style="background:${DOT[verdict]}"></span>` +
          `<span class="hub-name hidden sm:block rounded-md border bg-background/95 px-1.5 py-0.5 text-xs font-semibold text-foreground shadow-sm whitespace-nowrap">${h.name}</span>`
        el.addEventListener('click', () => pickRef.current(key))
        el.addEventListener('mouseenter', () => setHover(key))
        el.addEventListener('mouseleave', () => setHover(null))
        markers.current[key] = el
        new maplibregl.Marker({ element: el, anchor: LABEL_LEFT.has(key) ? 'right' : 'left', offset: LABEL_LEFT.has(key) ? [8, 0] : [-8, 0] })
          .setLngLat([h.lon, h.lat]).addTo(map)
        el.setAttribute('aria-label', `${h.name}: evening rush ${verdict}`)
      }
      if (hubRoutes) loadHubLines(hubRoutes).then((l) => { if (!gone) { linesRef.current = l; paint(zoomedRef.current ? hubRef.current : null) } }).catch(() => {})
      obs = new MutationObserver(async () => map?.setStyle(await basemapStyle(isDark()), { diff: false }))
      obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    })()
    return () => { gone = true; obs?.disconnect(); map?.remove(); mapRef.current = null; markers.current = {} }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Nothing lit on the opening (centred) view; a hub's routes show while pointed at, or once clicked.
  useEffect(() => { paint(hover ?? (zoomed ? hub : null)) })

  // Highlight the picked hub on the map.
  useEffect(() => {
    for (const [key, el] of Object.entries(markers.current)) {
      el.querySelector('.hub-name')?.classList.toggle('ring-2', key === hub)
      el.querySelector('.hub-name')?.classList.toggle('ring-primary', key === hub)
      el.style.zIndex = key === hub ? '2' : '1'
    }
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">The five hubs</CardTitle>
        <CardDescription>
          Each point is coloured by its evening-rush answer, Nov 20 – Dec 13. Point at a hub to light up the routes leaving it; click to zoom in and pick it for the questions below.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="relative">
        {zoomed && (
          <button type="button" onClick={showAll} className="absolute top-2 left-2 z-10 rounded-md border bg-background/95 px-2 py-1 text-xs font-medium shadow-sm hover:bg-muted">
            Show all five hubs
          </button>
        )}
        <div ref={box} className="h-[300px] overflow-hidden rounded-lg border bg-muted sm:h-[380px]" role="img" aria-label="Map of the five hubs: Port Authority, Journal Square, Hoboken, Newark Penn and Secaucus" />
        </div>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
          {Object.entries(HUB_POINTS).map(([key, h]) => {
            const r = pm(h.name)
            const verdict = r ? reading(r.carried_after, r.late_after) : 'too few'
            return (
              <li key={key}>
                <button type="button" onClick={() => pick(key)} onMouseEnter={() => setHover(key)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(key)} onBlur={() => setHover(null)} aria-pressed={key === hub}
                  className={cn('flex h-full w-full flex-col gap-0.5 rounded-lg border px-3 py-2 text-left transition-colors hover:bg-muted', key === hub && 'border-primary bg-muted')}>
                  <span className="flex items-center gap-2 font-medium">
                    <span className="size-2.5 shrink-0 rounded-full" style={{ background: DOT[verdict] }} />{h.name}
                  </span>
                  {r && (
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {Math.round(r.carried_after)}% · {verdict}
                      <span className="block">weekdays {Math.round(r.carried_after_weekday)}%, weekends {r.late_after_weekend < 50 ? 'too few' : `${Math.round(r.carried_after_weekend)}%`}</span>
                    </span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>Share of late evening-rush buses that were already late leaving:</span>
          <span><span className="mr-1 inline-block size-2.5 rounded-full align-middle" style={{ background: DOT['built up'] }} />built up on the road (under 47.5%)</span>
          <span><span className="mr-1 inline-block size-2.5 rounded-full align-middle" style={{ background: DOT['about half'] }} />about half</span>
          <span><span className="mr-1 inline-block size-2.5 rounded-full align-middle" style={{ background: DOT.carried }} />carried (over 52.5%)</span>
        </p>
      </CardContent>
    </Card>
  )
}
