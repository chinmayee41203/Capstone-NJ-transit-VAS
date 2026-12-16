// A small map in the All routes header. Clicking it opens a large map with every route's path drawn
// very lightly: a quick look at where NJ Transit's buses go before exploring the views below.
import { useEffect, useRef, useState } from 'react'
import { Maximize2 } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { basemapStyle, isDarkTheme } from '@/lib/basemap'

// Centred on North Jersey, where most routes run (Newark, Jersey City, Paterson, the Hudson waterfront).
const NJ: [[number, number], [number, number]] = [[-74.4, 40.6], [-73.95, 41.0]]
let linesCache: Promise<any> | null = null
const loadLines = () => (linesCache ??= fetch('./data/route_lines.geojson').then((r) => r.json()))

// One map of all route paths; `interactive` off gives a still thumbnail.
function useRoutesMap(box: React.RefObject<HTMLDivElement | null>, active: boolean, interactive: boolean) {
  useEffect(() => {
    if (!active) return
    let map: any, obs: MutationObserver | undefined, gone = false
    ;(async () => {
      const maplibregl = (await import('maplibre-gl')).default
      await import('maplibre-gl/dist/maplibre-gl.css')
      const [style, lines] = await Promise.all([basemapStyle(isDarkTheme()), loadLines()])
      if (gone || !box.current) return
      map = new maplibregl.Map({
        container: box.current, style,
        ...(interactive ? { bounds: NJ, fitBoundsOptions: { padding: 20 } } : { center: [-74.1, 40.83] as [number, number], zoom: 7.9 }),
        attributionControl: false, // map credit is in the site footer
        interactive, dragRotate: false, pitchWithRotate: false,
      })
      if (interactive) {
        map.touchZoomRotate.disableRotation()
        map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
      }
      map.on('style.load', () => {
        if (!map.getSource('routes')) map.addSource('routes', { type: 'geojson', data: lines })
        map.addLayer({ id: 'routes', type: 'line', source: 'routes', layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': isDarkTheme() ? '#7FB2FF' : '#1D5FC4', 'line-opacity': interactive ? 0.22 : 0.3,
            'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.6, 12, 1.6, 15, 3] } })
      })
      obs = new MutationObserver(async () => map?.setStyle(await basemapStyle(isDarkTheme()), { diff: false }))
      obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    })()
    return () => { gone = true; obs?.disconnect(); map?.remove() }
  }, [active, interactive, box])
}

export function RoutesMiniMap({ routes }: { routes: number }) {
  const thumb = useRef<HTMLDivElement>(null)
  const big = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [bigReady, setBigReady] = useState(false) // the dialog's box exists only once it has opened
  useRoutesMap(thumb, true, false)
  useRoutesMap(big, open && bigReady, true)
  useEffect(() => { if (!open) setBigReady(false) }, [open])

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label="Open a map of every route"
        className="group relative h-20 w-full shrink-0 overflow-hidden rounded-lg border bg-muted text-left shadow-sm transition hover:ring-2 hover:ring-primary/40 sm:h-16 sm:w-56">
        <div ref={thumb} className="pointer-events-none h-full w-full" />
        <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded-md border bg-background/90 px-1.5 py-0.5 text-[11px] font-medium shadow-sm">
          <Maximize2 className="size-3" /> All {routes} routes
        </span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-[min(96vw,1100px)] max-w-none sm:max-w-none" onOpenAutoFocus={() => setTimeout(() => setBigReady(true), 0)}>
          <DialogHeader>
            <DialogTitle>Where NJ Transit's buses go</DialogTitle>
            <DialogDescription>Every route's path from the timetable, drawn lightly; busier corridors look darker where routes share a road. It opens on North Jersey; zoom out for the South Jersey routes.</DialogDescription>
          </DialogHeader>
          <div ref={big} className="h-[70vh] overflow-hidden rounded-lg border bg-muted" role="img" aria-label="Map of every NJ Transit bus route" />
        </DialogContent>
      </Dialog>
    </>
  )
}
