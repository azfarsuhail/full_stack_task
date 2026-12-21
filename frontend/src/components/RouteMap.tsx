import { LngLatBounds, Map as MapLibre, Marker, NavigationControl, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { memo, useEffect, useRef, useState } from 'react'
import { checkpointsGeoJSON, heatmapGeoJSON, heatmapRadius, heatmapWeight, positionAt, routesGeoJSON } from '../map/layers'
import { EMPTY, INTERACTIVE_LAYERS, SOURCES, addAppLayers, applyFocus, highlightCheckpoint } from '../map/style'
import type { Analysis } from '../types'
import { CheckpointCard } from './CheckpointCard'

setWorkerUrl(workerUrl)

const BASEMAP = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json'

export interface Selection {
  routeId: string
  index: number
}

interface Props {
  analysis: Analysis | null
  focusedId: string
  hour: number
  selected: Selection | null
  onFocusRoute: (id: string) => void
  onSelect: (selection: Selection | null) => void
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
// Matches the CSS breakpoint where the checkpoint card is pinned over the top of the map.
const narrowScreen = () => window.matchMedia('(max-width: 900px)').matches
// Desktop card placement: keep it inside the map, and flip it below markers too close to the top.
const CARD_HALF_WIDTH = 130 + 8 // half of the 260 px card plus an edge margin
const CARD_CLEARANCE = 240 // room the tallest card needs above its marker
// The desktop timeline floats over the bottom of the map (about 130 px tall, 40 px up).
const DESKTOP_TIMELINE_PADDING = 190

function RouteMapImpl({ analysis, focusedId, hour, selected, onFocusRoute, onSelect }: Props) {
  const container = useRef<HTMLDivElement>(null)
  // Set once the style has loaded, so every effect below can assume sources and layers exist.
  const [map, setMap] = useState<MapLibre | null>(null)
  const [mapError, setMapError] = useState<string | null>(null)
  const [hovered, setHovered] = useState<Selection | null>(null)
  const [, setFrame] = useState(0) // re-render the floating card while the map moves

  // A DOM marker moves with a CSS transform; a GeoJSON source would re-tile on the worker every frame.
  const truck = useRef<Marker | null>(null)
  // Map listeners are bound once; they read the latest handlers through this ref.
  const handlers = useRef({ onFocusRoute, onSelect })
  useEffect(() => {
    handlers.current = { onFocusRoute, onSelect }
  }, [onFocusRoute, onSelect])

  // Create the map once, add our layers when the style loads, and wire pointer events.
  useEffect(() => {
    const map = new MapLibre({
      container: container.current!,
      style: BASEMAP,
      center: [-96, 38.5],
      zoom: 3.4,
      attributionControl: { compact: true },
    })
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    if (import.meta.env.DEV) Object.assign(window, { __map: map }) // for browser tests only

    map.on('error', (e) => {
      // Tile hiccups are retried by MapLibre; only a failed style leaves the map blank.
      if (!map.isStyleLoaded()) setMapError('The basemap could not load. Routes still draw once it does.')
      console.warn(e.error?.message)
    })

    map.on('load', () => {
      setMapError(null)
      addAppLayers(map)
      map.on('click', 'route-hit', (e) => {
        const id = e.features?.[0]?.properties?.id
        if (id) handlers.current.onFocusRoute(id)
      })
      map.on('click', 'checkpoints', (e) => {
        const p = e.features?.[0]?.properties
        if (p) handlers.current.onSelect({ routeId: p.routeId, index: p.index })
      })
      map.on('mousemove', 'checkpoints', (e) => {
        const p = e.features?.[0]?.properties
        if (p) setHovered({ routeId: p.routeId, index: p.index })
      })
      map.on('mouseleave', 'checkpoints', () => setHovered(null))
      for (const layer of INTERACTIVE_LAYERS) {
        map.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'))
        map.on('mouseleave', layer, () => (map.getCanvas().style.cursor = ''))
      }
      map.on('move', () => setFrame((n) => n + 1))
      setMap(map)
    })

    const truckEl = document.createElement('div')
    truckEl.className = 'truck-marker'
    truckEl.setAttribute('aria-hidden', 'true')
    truck.current = new Marker({ element: truckEl })

    return () => {
      setMap(null)
      truck.current?.remove()
      map.remove()
    }
  }, [])

  // New analysis: load all data once and frame the routes.
  useEffect(() => {
    if (!map) return
    const source = (id: (typeof SOURCES)[number]) => map.getSource(id) as GeoJSONSource
    if (!analysis) {
      for (const id of SOURCES) source(id).setData(EMPTY)
      truck.current?.remove()
      return
    }
    source('routes').setData(routesGeoJSON(analysis))
    source('checkpoints').setData(checkpointsGeoJSON(analysis))
    source('heat').setData(heatmapGeoJSON(analysis.heatmap))
    map.setPaintProperty('heat', 'heatmap-radius', heatmapRadius(analysis.heatmap.cell_deg))

    const bounds = new LngLatBounds()
    for (const route of analysis.routes) for (const c of route.geometry.coordinates) bounds.extend(c)
    const bottom = narrowScreen() ? 40 : DESKTOP_TIMELINE_PADDING
    map.fitBounds(bounds, { padding: { top: 60, bottom, left: 60, right: 60 }, duration: reducedMotion() ? 0 : 900 })
  }, [map, analysis])

  useEffect(() => {
    if (map) applyFocus(map, focusedId)
  }, [map, focusedId, analysis])

  // Forecast hour: swap the heatmap weight expression and move the truck. No data is re-sent.
  useEffect(() => {
    if (!map || !analysis) return
    map.setPaintProperty('heat', 'heatmap-weight', heatmapWeight(hour, analysis.heatmap.hours))
    const route = analysis.routes.find((r) => r.id === focusedId)
    if (route) {
      const at = Date.parse(analysis.heatmap.start) + hour * 3_600_000
      truck.current?.setLngLat(positionAt(route, at)).addTo(map)
    }
  }, [map, analysis, hour, focusedId])

  useEffect(() => {
    if (map) highlightCheckpoint(map, selected)
  }, [map, selected, analysis])

  // Selecting a checkpoint makes sure both it and its card are visible.
  useEffect(() => {
    if (!map || !analysis || !selected) return
    const cp = analysis.routes.find((r) => r.id === selected.routeId)?.checkpoints[selected.index]
    if (!cp) return
    const duration = reducedMotion() ? 0 : 600
    if (narrowScreen()) {
      // The card covers the top of the map here: bring the map on screen (rows sit far below it)
      // and park the marker in the lower part, clear of the card.
      if (container.current && container.current.getBoundingClientRect().top < 0) {
        container.current.scrollIntoView({ block: 'start', behavior: duration ? 'smooth' : 'auto' })
      }
      map.easeTo({ center: [cp.lng, cp.lat], offset: [0, map.getContainer().clientHeight * 0.25], duration })
    } else if (!map.getBounds().contains([cp.lng, cp.lat])) {
      map.easeTo({ center: [cp.lng, cp.lat], duration })
    }
  }, [map, analysis, selected])

  const shown = hovered ?? selected
  const shownRoute = shown && analysis?.routes.find((r) => r.id === shown.routeId)
  const shownCp = shownRoute ? shownRoute.checkpoints[shown.index] : null
  const anchor = shownCp && map ? map.project([shownCp.lng, shownCp.lat]) : null
  const cardX = anchor && map ? Math.min(Math.max(anchor.x, CARD_HALF_WIDTH), map.getContainer().clientWidth - CARD_HALF_WIDTH) : 0

  return (
    <div className="absolute inset-0 max-[900px]:relative max-[900px]:h-[55dvh]">
      {/* MapLibre forces position: relative on this element, so size it instead of positioning it. */}
      <div ref={container} className="h-full w-full" role="region" aria-label="Route map" />
      {mapError && (
        <p role="alert" className="absolute top-3 left-3 rounded-md border-l-3 border-destructive bg-card px-3 py-2 text-sm">
          {mapError}
        </p>
      )}
      {shownCp && anchor && shownRoute && (
        <div className="card-anchor pointer-events-none absolute top-0 left-0 z-20" style={{ transform: `translate(${cardX}px, ${anchor.y}px)` }}>
          <CheckpointCard
            routeId={shownRoute.id}
            checkpoint={shownCp}
            below={anchor.y < CARD_CLEARANCE}
            onClose={!hovered && selected ? () => onSelect(null) : undefined}
          />
        </div>
      )}
    </div>
  )
}

export const RouteMap = memo(RouteMapImpl)
