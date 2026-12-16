// Independent Analysis map: where my buses go. Every one of my routes is drawn faint; the picked route
// is drawn on top, coloured by fare zone, with a faint circle around each zone's stops. The side panel
// lists the zones; pointing at one picks it out on the map. Clicking a faint route opens that route.
import { useEffect, useRef, useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'
import { basemapStyle } from '@/lib/basemap'

type Pt = { name: string; lat: number; lon: number }
type MapRoute = {
  route: string; name: string
  segments: { dir: number; zone: number | null; coords: [number, number][] }[]
  zones: { zone: number; area: string; stops: Pt[]; listed: number }[]
  boundaries: string[]; end_to_end_zones: number | null
}
type MapData = { routes: Record<string, MapRoute> }

const ZONE = ['#1D5FC4', '#C2470E', '#2E8B57', '#8A4FBF', '#B8860B']
const zoneColor = (z: number | null) => (z == null ? '#8A8F98' : ZONE[(z - 1) % ZONE.length])
const EMPTY = { type: 'FeatureCollection', features: [] as any[] }


// A circle (as a polygon) around a zone's stops: centred on them, wide enough to hold them all.
function zoneCircle(stops: Pt[]) {
  const lat = stops.reduce((a, p) => a + p.lat, 0) / stops.length
  const lon = stops.reduce((a, p) => a + p.lon, 0) / stops.length
  const kx = 111.32 * Math.cos((lat * Math.PI) / 180), ky = 110.57
  const far = Math.max(...stops.map((p) => Math.hypot((p.lon - lon) * kx, (p.lat - lat) * ky)))
  const rKm = Math.max(0.45, far + 0.3)
  const ring = Array.from({ length: 65 }, (_, i) => {
    const a = (i / 64) * 2 * Math.PI
    return [lon + (rKm * Math.cos(a)) / kx, lat + (rKm * Math.sin(a)) / ky]
  })
  return { ring, centre: [lon, lat] as [number, number] }
}

const ROUTE = ['#1D5FC4', '#C2470E', '#2E8B57', '#8A4FBF', '#B8860B', '#D6336C']
// 88C runs on route 88's roads, so the overview draws them once as "88 / 88C".
const overviewKeys = (data: MapData) => Object.keys(data.routes).filter((k) => !(k === '88C' && data.routes['88']))
const routeColor = (data: MapData, k: string) => ROUTE[Math.max(0, overviewKeys(data).indexOf(k === '88C' ? '88' : k)) % ROUTE.length]
const routeLabel = (data: MapData, k: string) => (k === '88' && data.routes['88C'] ? '88 / 88C' : k)

function overview(data: MapData) {
  return {
    faint: EMPTY, circles: EMPTY, labels: EMPTY, stops: EMPTY,
    line: { type: 'FeatureCollection', features: overviewKeys(data).flatMap((k) => data.routes[k].segments.map((sg) => ({
      type: 'Feature', properties: { key: k, color: routeColor(data, k), label: routeLabel(data, k) }, geometry: { type: 'LineString', coordinates: sg.coords },
    }))) },
  }
}

function featuresFor(data: MapData, key: string | null) {
  if (key == null) return overview(data)
  const r = data.routes[key]
  const others = Object.entries(data.routes).filter(([k, x]) => k !== key && x.route !== r?.route)
  const faint = {
    type: 'FeatureCollection',
    features: others.flatMap(([k, x]) => x.segments.map((s) => ({ type: 'Feature', properties: { key: k }, geometry: { type: 'LineString', coordinates: s.coords } }))),
  }
  if (!r) return { faint, line: EMPTY, circles: EMPTY, labels: EMPTY, stops: EMPTY }
  const line = { type: 'FeatureCollection', features: r.segments.map((s) => ({ type: 'Feature', properties: { zone: s.zone ?? 0, color: zoneColor(s.zone) }, geometry: { type: 'LineString', coordinates: s.coords } })) }
  const zs = r.zones.filter((z) => z.stops.length)
  const circ = zs.map((z) => ({ z, ...zoneCircle(z.stops) }))
  return {
    faint, line,
    circles: { type: 'FeatureCollection', features: circ.map(({ z, ring }) => ({ type: 'Feature', id: z.zone, properties: { zone: z.zone, color: zoneColor(z.zone) }, geometry: { type: 'Polygon', coordinates: [ring] } })) },
    labels: { type: 'FeatureCollection', features: circ.map(({ z, ring }) => ({ type: 'Feature', properties: { zone: z.zone, color: zoneColor(z.zone), label: `Zone ${z.zone}` }, geometry: { type: 'Point', coordinates: ring[16] } })) },
    stops: { type: 'FeatureCollection', features: zs.flatMap((z) => z.stops.map((p) => ({ type: 'Feature', properties: { zone: z.zone, color: zoneColor(z.zone), name: p.name }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } }))) },
  }
}

function bounds(r: MapRoute | MapRoute[] | undefined): [[number, number], [number, number]] | null {
  const pts = (Array.isArray(r) ? r : r ? [r] : []).flatMap((x) => x.segments.flatMap((s) => s.coords))
  if (!pts.length) return null
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
  return [[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]]
}

export function MyRoutesMap({ routeKey, onSelect, keys }: { routeKey: string; onSelect: (key: string) => void; keys: string[] }) {
  const box = useRef<HTMLDivElement>(null)
  const mapRef = useRef<any>(null)
  const [data, setData] = useState<MapData | null>(null)
  const [ready, setReady] = useState(0) // bumps when the style (re)loads
  const [hoverZone, setHoverZone] = useState<number | null>(null)
  const [zoomZone, setZoomZone] = useState<number | null>(null) // a clicked zone: the map zooms in on it
  const litZone = hoverZone ?? zoomZone
  const [hoverRoute, setHoverRoute] = useState<string | null>(null)
  // null = the opening view (all my routes); a key = that route with its fare zones.
  const [focus, setFocus] = useState<string | null>(null)
  const focusRef = useRef(focus)
  focusRef.current = focus
  const pick = (k: string) => { setHoverRoute(null); setHoverZone(null); setFocus(k); onSelect(k) }
  const pickRef = useRef(pick)
  pickRef.current = pick
  // A route picked elsewhere on the page (table, route bar, a question) opens here too.
  const firstKey = useRef(true)
  useEffect(() => { if (firstKey.current) { firstKey.current = false; return } setFocus(routeKey) }, [routeKey])
  const frame = (d: MapData, k: string | null) => bounds(k ? d.routes[k] : Object.values(d.routes))

  useEffect(() => { fetch('./data/personal_map.json').then((r) => (r.ok ? r.json() : null)).then(setData).catch(() => {}) }, [])

  useEffect(() => {
    if (!data) return
    let map: any, obs: MutationObserver | undefined, gone = false
    ;(async () => {
      const maplibregl = (await import('maplibre-gl')).default
      await import('maplibre-gl/dist/maplibre-gl.css')
      const isDark = () => document.documentElement.classList.contains('dark')
      const style = await basemapStyle(isDark())
      if (gone || !box.current) return
      map = new maplibregl.Map({
        container: box.current, style, attributionControl: false, // map credit is in the site footer
        bounds: frame(data, null) ?? [[-74.2, 40.65], [-73.95, 40.85]] as [[number, number], [number, number]],
        fitBoundsOptions: { padding: 40 }, dragRotate: false, pitchWithRotate: false, cooperativeGestures: true,
      })
      map.touchZoomRotate.disableRotation()
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
      mapRef.current = map
      map.on('style.load', () => {
        const dark = isDark()
        for (const id of ['faint', 'line', 'circles', 'labels', 'stops']) if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: EMPTY })
        map.addLayer({ id: 'circles-fill', type: 'fill', source: 'circles', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['case', ['boolean', ['feature-state', 'hi'], false], 0.16, 0.07] } })
        map.addLayer({ id: 'circles-edge', type: 'line', source: 'circles', paint: { 'line-color': ['get', 'color'], 'line-opacity': 0.45, 'line-width': 1, 'line-dasharray': [3, 2] } })
        map.addLayer({ id: 'faint', type: 'line', source: 'faint', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': dark ? '#9AA3AF' : '#6B7280', 'line-opacity': 0.35, 'line-width': 2 } })
        map.addLayer({ id: 'faint-hit', type: 'line', source: 'faint', paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 12 } })
        map.addLayer({ id: 'line-casing', type: 'line', source: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': dark ? '#111318' : '#FFFFFF', 'line-width': 7, 'line-opacity': 0.9 } })
        map.addLayer({ id: 'line', type: 'line', source: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 4 } })
        map.addLayer({ id: 'route-labels', type: 'symbol', source: 'line', filter: ['has', 'label'],
          layout: { 'symbol-placement': 'line', 'symbol-spacing': 260, 'text-field': ['get', 'label'], 'text-size': 12, 'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'] },
          paint: { 'text-color': ['get', 'color'], 'text-halo-color': dark ? '#111318' : '#FFFFFF', 'text-halo-width': 2 } })
        map.addLayer({ id: 'stops', type: 'circle', source: 'stops', paint: { 'circle-radius': 4, 'circle-color': ['get', 'color'], 'circle-stroke-color': dark ? '#111318' : '#FFFFFF', 'circle-stroke-width': 1.5 } })
        map.addLayer({ id: 'labels', type: 'symbol', source: 'labels', layout: { 'text-field': ['get', 'label'], 'text-size': 12, 'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'], 'text-allow-overlap': true },
          paint: { 'text-color': ['get', 'color'], 'text-halo-color': dark ? '#111318' : '#FFFFFF', 'text-halo-width': 1.5 } })
        setReady((n) => n + 1)
      })
      map.on('mouseenter', 'faint-hit', () => { map.getCanvas().style.cursor = 'pointer' })
      map.on('mouseleave', 'faint-hit', () => { map.getCanvas().style.cursor = '' })
      map.on('click', 'faint-hit', (e: any) => { const k = e.features?.[0]?.properties?.key; if (k) pickRef.current(k) })
      // Opening view: click a route to open it.
      map.on('click', 'line', (e: any) => { const k = e.features?.[0]?.properties?.key; if (k && focusRef.current == null) pickRef.current(k) })
      map.on('mouseenter', 'line', () => { if (focusRef.current == null) map.getCanvas().style.cursor = 'pointer' })
      map.on('mouseleave', 'line', () => { map.getCanvas().style.cursor = '' })
      const tip = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 8 })
      map.on('mouseenter', 'stops', (e: any) => { const f = e.features[0]; tip.setLngLat(f.geometry.coordinates).setHTML(`<b>Zone ${f.properties.zone}</b><br>${f.properties.name}`).addTo(map) })
      map.on('mouseleave', 'stops', () => tip.remove())
      obs = new MutationObserver(async () => map?.setStyle(await basemapStyle(isDark()), { diff: false }))
      obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    })()
    return () => { gone = true; obs?.disconnect(); map?.remove(); mapRef.current = null }
  }, [data])

  // Draw the picked route and frame it.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !data || !ready || !map.getSource('line')) return
    const f = featuresFor(data, focus)
    for (const id of ['faint', 'line', 'circles', 'labels', 'stops'] as const) map.getSource(id).setData(f[id])
  }, [data, focus, ready])
  useEffect(() => {
    const map = mapRef.current, b = data && frame(data, focus)
    if (map && b) map.fitBounds(b, { padding: 40, duration: 700 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, focus])
  // Pointing at a bus (opening view) or a zone (one route open) makes it dark and bold; the map stays
  // where it is (the + and - buttons zoom). Clicking a zone zooms in on it; clicking it again zooms out.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready || !map.getLayer('line') || !data) return
    const overviewMode = focus == null
    const hi: any = overviewMode
      ? (hoverRoute ? ['==', ['get', 'key'], hoverRoute] : null)
      : (litZone != null ? ['==', ['get', 'zone'], litZone] : null)
    const base = overviewMode ? { w: 3, o: 0.45 } : { w: 4, o: 1 }
    map.setPaintProperty('line', 'line-width', hi ? ['case', hi, 7, base.w] : base.w)
    map.setPaintProperty('line', 'line-opacity', hi ? ['case', hi, 1, overviewMode ? 0.2 : 0.35] : base.o)
    map.setPaintProperty('line-casing', 'line-opacity', overviewMode ? (hi ? ['case', hi, 0.9, 0] : 0) : 0.9)
    map.setPaintProperty('line-casing', 'line-width', hi ? ['case', hi, 10, 7] : 7)
    map.setLayoutProperty('route-labels', 'text-size', hi ? ['case', hi, 15, 12] : 12)
    map.setPaintProperty('route-labels', 'text-opacity', hi ? ['case', hi, 1, 0.35] : 1)
  }, [hoverRoute, litZone, focus, ready, data])

  useEffect(() => { setZoomZone(null) }, [focus])
  const firstZoom = useRef(true)
  useEffect(() => {
    const map = mapRef.current
    if (firstZoom.current) { firstZoom.current = false; return }
    if (!map || !data || focus == null) return
    let b: [[number, number], [number, number]] | null = null
    if (zoomZone != null) {
      const pts = data.routes[focus].segments.filter((sg) => sg.zone === zoomZone).flatMap((sg) => sg.coords)
        .concat((data.routes[focus].zones.find((z) => z.zone === zoomZone)?.stops ?? []).map((p) => [p.lon, p.lat] as [number, number]))
      if (pts.length) b = [[Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1]))], [Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))]]
    } else b = frame(data, focus)
    if (b) map.fitBounds(b, { padding: zoomZone != null ? 60 : 40, maxZoom: 14, duration: 600 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoomZone])

  // A zone pointed at also gets a slightly stronger circle.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready || !map.getSource('circles')) return
    for (const z of (focus ? data?.routes[focus]?.zones : null) ?? []) map.setFeatureState({ source: 'circles', id: z.zone }, { hi: z.zone === litZone })
  }, [litZone, data, focus, ready])

  const r = focus && data ? data.routes[focus] : undefined
  return (
    <Card>
      <CardHeader>
        <CardTitle>{r ? `Where route ${focus} goes, and its fare zones` : 'Where my buses go'}</CardTitle>
        <CardDescription>
          {r
            ? <>The coloured line is route {focus}, one colour per fare zone, with a faint circle around each zone's stops. My other routes are in grey: click one to open it.</>
            : <>All six of my routes. Pick one, on the map or below, to see its fare zones.</>}
        </CardDescription>
        <ToggleGroup type="single" variant="outline" size="sm" value={focus ?? 'all'} onValueChange={(v) => { if (!v || v === 'all') { setHoverZone(null); setFocus(null) } else pick(v) }} aria-label="Route on the map" className="mt-1 flex-wrap justify-start">
          <ToggleGroupItem value="all" className="px-3">All my routes</ToggleGroupItem>
          {keys.map((k) => <ToggleGroupItem key={k} value={k} className="px-3 font-semibold">{k}</ToggleGroupItem>)}
        </ToggleGroup>
      </CardHeader>
      <CardContent className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div ref={box} className="h-[320px] overflow-hidden rounded-lg border bg-muted sm:h-[420px]" role="img" aria-label={r ? `Map of route ${focus} coloured by fare zone` : 'Map of all my routes'} />
        <div className="flex flex-col gap-2">
          {!data && <p className="text-sm text-muted-foreground">Loading the map…</p>}
          {data && !r && (
            <>
              <ol className="flex flex-col gap-2">
                {keys.filter((k) => overviewKeys(data).includes(k)).map((k) => {
                  const x = data.routes[k]
                  return (
                    <li key={k}>
                      <button type="button" onClick={() => pick(k)} onMouseEnter={() => setHoverRoute(k)} onMouseLeave={() => setHoverRoute(null)}
                        onFocus={() => setHoverRoute(k)} onBlur={() => setHoverRoute(null)}
                        className={cn('flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors hover:bg-muted', hoverRoute === k && 'bg-muted')}>
                        <span className="h-1 w-5 shrink-0 rounded-full" style={{ background: routeColor(data, k) }} />
                        <span className="min-w-0 flex-1">
                          <span className="font-semibold">{routeLabel(data, k)}</span> <span className="text-sm text-muted-foreground">{x.name}</span>
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground">{x.zones.length} {x.zones.length === 1 ? 'zone' : 'zones'}</span>
                      </button>
                    </li>
                  )
                })}
              </ol>
              <p className="text-xs text-muted-foreground">Point at a route to pick it out; click it for its fare zones.</p>
            </>
          )}
          {r && (
            <>
              <p className="text-sm">
                <b>{r.zones.length === 1 ? 'One fare zone' : `${r.zones.length} fare zones`}</b>
                {r.end_to_end_zones ? <span className="text-muted-foreground"> · end to end is {r.end_to_end_zones} {r.end_to_end_zones === 1 ? 'zone' : 'zones'}</span> : null}
              </p>
              <ol className="flex flex-col gap-2">
                {r.zones.map((z) => (
                  <li key={z.zone} onMouseEnter={() => setHoverZone(z.zone)} onMouseLeave={() => setHoverZone(null)}
                    onClick={() => setZoomZone(zoomZone === z.zone ? null : z.zone)} role="button" tabIndex={0} aria-pressed={zoomZone === z.zone}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setZoomZone(zoomZone === z.zone ? null : z.zone) } }}
                    className={cn('cursor-pointer rounded-lg border px-3 py-2 transition-colors hover:bg-muted', zoomZone === z.zone && 'border-primary bg-muted')}>
                    <div className="flex items-center gap-2 font-medium">
                      <span className="size-3 shrink-0 rounded-full" style={{ background: zoneColor(z.zone) }} />
                      Zone {z.zone} <span className="font-normal text-muted-foreground">· {z.area}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">{z.stops.map((p) => p.name).join(' · ') || 'No stops placed on the map'}</p>
                  </li>
                ))}
              </ol>
              {r.boundaries.length > 0 && (
                <p className="text-xs text-muted-foreground"><b className="text-foreground">Zone lines:</b> {r.boundaries.join('; ')}.</p>
              )}
              <button type="button" onClick={() => { setHoverZone(null); setFocus(null) }}
                className="self-start rounded-md border px-2.5 py-1 text-sm font-medium hover:bg-muted">← Back to all my routes</button>
              <p className="text-xs text-muted-foreground">Point at a zone to light up its stretch of the route; click it to zoom in, and click again to zoom out. Zones and stops are from the route's timetable; the fare calculator further down prices a trip between any two zones.</p>
            </>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
