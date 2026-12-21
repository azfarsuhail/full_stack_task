import { Compass, Navigation } from 'lucide-react'
import { Map as MapLibre, Marker, NavigationControl, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { memo, useEffect, useRef, useState } from 'react'
import { checkpointsGeoJSON, heatmapGeoJSON, heatmapRadius, heatmapWeight, positionAt, routesGeoJSON } from '../map/layers'
import { type Coord, type Padding, WORLD_BOUNDS, bearingDeg, cameraForRoute, diagonalMinZoom, tripBounds } from '../map/camera'
import { EMPTY, INTERACTIVE_LAYERS, SOURCES, addAppLayers, applyFocus, highlightCheckpoint } from '../map/style'
import { MAP_LEFT_INSET, isNarrow, prefersReducedMotion as reducedMotion } from '../layout'
import { createTruckElement } from '../map/truck'
import type { Theme } from '../hooks/useTheme'
import type { Analysis } from '../types'
import { CheckpointCard } from './CheckpointCard'

setWorkerUrl(workerUrl)

const BASEMAP: Record<Theme, string> = {
  dark: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
  light: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
}

export interface Selection {
  routeId: string
  index: number
}

interface Props {
  theme: Theme
  analysis: Analysis | null
  focusedId: string
  hour: number
  selected: Selection | null
  onFocusRoute: (id: string) => void
  onSelect: (selection: Selection | null) => void
}

// Continental US, so the first screen is already about US trucking.
const US_BOUNDS: [[number, number], [number, number]] = [[-124.8, 24.4], [-66.9, 49.4]]

/** Map padding that keeps framed content out from under the floating desktop panel and timeline. */
function framePadding(extra: number, bottom: number): Padding {
  return isNarrow()
    ? { top: extra, right: extra, bottom: extra, left: extra }
    : { top: extra, right: extra, bottom, left: MAP_LEFT_INSET + extra }
}

type Orientation = 'destination' | 'north'

// Desktop card placement: keep it inside the map, and flip it below markers too close to the top.
const CARD_HALF_WIDTH = 130 + 8 // half of the 260 px card plus an edge margin
const CARD_CLEARANCE = 240 // room the tallest card needs above its marker
// The desktop timeline floats over the bottom of the map (about 135 px tall, 40 px up).
const DESKTOP_TIMELINE_PADDING = 200

function RouteMapImpl({ theme, analysis, focusedId, hour, selected, onFocusRoute, onSelect }: Props) {
  const container = useRef<HTMLDivElement>(null)
  // Set once the style has loaded, so every effect below can assume sources and layers exist.
  const [map, setMap] = useState<MapLibre | null>(null)
  const [mapError, setMapError] = useState<string | null>(null)
  const [hovered, setHovered] = useState<Selection | null>(null)
  const [, setFrame] = useState(0) // re-render the floating card while the map moves

  // A DOM marker moves with a CSS transform; a GeoJSON source would re-tile on the worker every frame.
  const truck = useRef<Marker | null>(null)
  // The MapLibre instance itself; `map` state above is only set while our layers exist.
  const instance = useRef<MapLibre | null>(null)
  const styleTheme = useRef(theme)
  const framed = useRef<{ analysis: Analysis; mode: Orientation } | null>(null)
  // Extra zoom floor while rotated (see the framing effect); re-applied on resize.
  const rotatedMinZoom = useRef<number | null>(null)
  // Destination-up is the default for every new trip; the toggle only applies to the trip it was set on.
  const [orientation, setOrientation] = useState<{ analysis: Analysis | null; mode: Orientation }>({ analysis: null, mode: 'destination' })
  const mode: Orientation = orientation.analysis === analysis ? orientation.mode : 'destination'
  // Map listeners are bound once; they read the latest handlers through this ref.
  const handlers = useRef({ onFocusRoute, onSelect })
  useEffect(() => {
    handlers.current = { onFocusRoute, onSelect }
  }, [onFocusRoute, onSelect])

  // Create the map once, add our layers when the style loads, and wire pointer events.
  useEffect(() => {
    const map = new MapLibre({
      container: container.current!,
      style: BASEMAP[theme],
      bounds: US_BOUNDS,
      fitBoundsOptions: { padding: framePadding(24, 24) },
      attributionControl: { compact: true },
      // Rotation is programmatic only (the orientation toggle); no free rotate or tilt.
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      maxPitch: 0,
      // One world, and the camera may not leave it, so no empty space ever shows beyond its edges.
      renderWorldCopies: false,
      maxBounds: WORLD_BOUNDS,
    })
    map.touchZoomRotate.disableRotation()
    map.keyboard.disableRotation()
    // The world must cover the viewport's diagonal; while rotated, the trip's floor applies too.
    const fitMinZoom = () => map.setMinZoom(Math.max(diagonalMinZoom(map), rotatedMinZoom.current ?? -Infinity))
    fitMinZoom()
    map.on('resize', fitMinZoom)
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    if (import.meta.env.DEV) Object.assign(window, { __map: map }) // for browser tests only

    map.on('error', (e) => {
      // Tile hiccups are retried by MapLibre; only a failed style leaves the map blank.
      if (!map.isStyleLoaded()) setMapError('The basemap could not load. Routes still draw once it does.')
      console.warn(e.error?.message)
    })

    map.on('load', () => {
      setMapError(null)
      addAppLayers(map, styleTheme.current)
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

    // rotationAlignment 'map': the truck's heading is relative to north, so it stays on the road when the map rotates.
    truck.current = new Marker({ element: createTruckElement(), rotationAlignment: 'map', pitchAlignment: 'map' })

    instance.current = map
    return () => {
      setMap(null)
      truck.current?.remove()
      map.remove()
      instance.current = null
    }
    // Created once; theme changes swap the style below instead of rebuilding the map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Theme: swap the basemap. setStyle drops our layers, so mark the map not-ready, re-add them when
  // the new style loads, and let every data effect below re-run against the fresh layers.
  useEffect(() => {
    const m = instance.current
    if (!m || styleTheme.current === theme) return
    styleTheme.current = theme
    setMap(null)
    m.once('style.load', () => {
      addAppLayers(m, theme)
      setMap(m)
    })
    m.setStyle(BASEMAP[theme])
  }, [theme])

  // Load the analysis into our sources (again after a basemap swap).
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
  }, [map, analysis])

  // Frame all routes for a new trip or a new orientation (not after a basemap swap, so the view holds).
  // Destination-up rotates the map so the origin -> destination bearing points to the top of the screen.
  useEffect(() => {
    if (!map) return
    const unlock = () => {
      rotatedMinZoom.current = null
      map.setMaxBounds(WORLD_BOUNDS)
      map.setMinZoom(diagonalMinZoom(map))
    }
    if (!analysis) {
      // No trip: always north up, whole world available.
      framed.current = null
      unlock()
      if (map.getBearing() !== 0) map.easeTo({ bearing: 0, duration: reducedMotion() ? 0 : 600 })
      return
    }
    if (framed.current?.analysis === analysis && framed.current.mode === mode) return
    framed.current = { analysis, mode }
    const from: Coord = [analysis.origin.lng, analysis.origin.lat]
    const to: Coord = [analysis.destination.lng, analysis.destination.lat]
    const bearing = mode === 'destination' ? bearingDeg(from, to) : 0
    const coords = analysis.routes.flatMap((r) => r.geometry.coordinates)
    const camera = cameraForRoute(map, coords, bearing, framePadding(60, DESKTOP_TIMELINE_PADDING))
    unlock()
    map.easeTo({ ...camera, duration: reducedMotion() ? 0 : 900 })
    if (mode === 'destination') {
      // Once framed, keep the rotated view near the trip: one zoom level of slack, panning within a
      // wide margin. Applied after the move so the limits never yank the camera mid-animation.
      map.once('moveend', () => {
        rotatedMinZoom.current = Math.max(diagonalMinZoom(map), camera.zoom - 1)
        map.setMinZoom(rotatedMinZoom.current)
        map.setMaxBounds(tripBounds(coords))
      })
    }
  }, [map, analysis, mode])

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
      const { coord, heading } = positionAt(route, at)
      truck.current?.setLngLat(coord).setRotation(heading).addTo(map)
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
    if (isNarrow()) {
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
  // Keep the floating card inside the visible map: right of the desktop panel, left of the map edge.
  const cardMinX = (isNarrow() ? 0 : MAP_LEFT_INSET) + CARD_HALF_WIDTH
  const cardX = anchor && map ? Math.min(Math.max(anchor.x, cardMinX), map.getContainer().clientWidth - CARD_HALF_WIDTH) : 0

  return (
    <div className="absolute inset-0 max-[900px]:relative max-[900px]:h-[55dvh]">
      {/* MapLibre forces position: relative on this element, so size it instead of positioning it. */}
      <div ref={container} className="h-full w-full" role="region" aria-label="Route map" />
      {mapError && (
        <p role="alert" className="absolute top-3 left-3 rounded-md border-l-3 border-destructive bg-card px-3 py-2 text-sm">
          {mapError}
        </p>
      )}
      {analysis && (
        // Sits under MapLibre's zoom buttons (29 px each on desktop, 44 px on phones).
        <button
          type="button"
          aria-pressed={mode === 'destination'}
          aria-label={mode === 'destination' ? 'Destination up. Switch to north up' : 'North up. Switch to destination up'}
          onClick={() => setOrientation({ analysis, mode: mode === 'destination' ? 'north' : 'destination' })}
          className="absolute top-[78px] right-2.5 z-10 flex h-11 cursor-pointer items-center gap-1.5 rounded-full border bg-background/90 px-3.5 text-xs font-semibold shadow-lg backdrop-blur-md transition-colors hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none max-[900px]:top-[108px]"
        >
          {mode === 'destination' ? (
            <Navigation className="size-3.5 fill-primary text-primary" aria-hidden="true" />
          ) : (
            <Compass className="size-3.5" aria-hidden="true" />
          )}
          {mode === 'destination' ? 'Destination up' : 'North up'}
        </button>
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
