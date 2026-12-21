import { LngLatBounds, Map as MapLibre, Marker, NavigationControl, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { FeatureCollection } from 'geojson'
import { memo, useEffect, useRef, useState } from 'react'
import {
  HEATMAP_COLOR,
  HEATMAP_INTENSITY,
  RISK_MATCH,
  checkpointsGeoJSON,
  heatmapGeoJSON,
  heatmapRadius,
  heatmapWeight,
  isFocused,
  positionAt,
  routeColor,
  routesGeoJSON,
} from '../map/layers'
import type { Analysis } from '../types'
import { CheckpointCard } from './CheckpointCard'

setWorkerUrl(workerUrl)

const BASEMAP = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json'
const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] }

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

function RouteMapImpl({ analysis, focusedId, hour, selected, onFocusRoute, onSelect }: Props) {
  const container = useRef<HTMLDivElement>(null)
  // Set once the style has loaded, so every effect below can assume sources and layers exist.
  const [map, setMap] = useState<MapLibre | null>(null)
  const [mapError, setMapError] = useState<string | null>(null)
  const [hovered, setHovered] = useState<Selection | null>(null)
  const [, setFrame] = useState(0) // re-render the floating card while the map moves

  // Handlers change identity each render; the map listeners read the latest through refs.
  // A DOM marker moves with a CSS transform; a GeoJSON source would re-tile on the worker every frame.
  const truck = useRef<Marker | null>(null)
  const handlers = useRef({ onFocusRoute, onSelect })
  useEffect(() => {
    handlers.current = { onFocusRoute, onSelect }
  }, [onFocusRoute, onSelect])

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
      const firstLabel = map.getStyle().layers.find((l) => l.type === 'symbol')?.id

      map.addSource('heat', { type: 'geojson', data: EMPTY })
      map.addSource('routes', { type: 'geojson', data: EMPTY })
      map.addSource('checkpoints', { type: 'geojson', data: EMPTY })

      // Heatmap and routes sit under place labels so city names stay readable.
      map.addLayer(
        {
          id: 'heat',
          type: 'heatmap',
          source: 'heat',
          paint: {
            'heatmap-weight': 0,
            'heatmap-intensity': HEATMAP_INTENSITY,
            'heatmap-color': HEATMAP_COLOR,
            'heatmap-opacity': 0.9,
          },
        },
        firstLabel,
      )
      map.addLayer({
        id: 'route-casing',
        type: 'line',
        source: 'routes',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#05080a', 'line-width': 7, 'line-opacity': 0.7 },
      }, firstLabel)
      map.addLayer({
        id: 'route-line',
        type: 'line',
        source: 'routes',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': routeColor(), 'line-width': 3, 'line-opacity': 0.6 },
      }, firstLabel)
      // Wide transparent line so routes are easy to click.
      map.addLayer({
        id: 'route-hit',
        type: 'line',
        source: 'routes',
        paint: { 'line-color': '#000', 'line-width': 18, 'line-opacity': 0 },
      }, firstLabel)
      map.addLayer({
        id: 'checkpoints',
        type: 'circle',
        source: 'checkpoints',
        paint: {
          'circle-color': RISK_MATCH,
          'circle-stroke-color': ['case', ['get', 'override'], '#ffffff', '#05080a'],
          'circle-stroke-width': ['case', ['get', 'override'], 2.5, 1.5],
          'circle-radius': 4,
        },
      })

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
      for (const layer of ['route-hit', 'checkpoints']) {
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
    const source = (id: string) => map.getSource(id) as GeoJSONSource
    if (!analysis) {
      for (const id of ['heat', 'routes', 'checkpoints']) source(id).setData(EMPTY)
      truck.current?.remove()
      return
    }
    source('routes').setData(routesGeoJSON(analysis))
    source('checkpoints').setData(checkpointsGeoJSON(analysis))
    source('heat').setData(heatmapGeoJSON(analysis.heatmap))
    map.setPaintProperty('heat', 'heatmap-radius', heatmapRadius(analysis.heatmap.cell_deg))

    const bounds = new LngLatBounds()
    for (const route of analysis.routes) for (const c of route.geometry.coordinates) bounds.extend(c)
    map.fitBounds(bounds, { padding: { top: 60, bottom: 140, left: 60, right: 60 }, duration: reducedMotion() ? 0 : 900 })
  }, [map, analysis])

  // Focus: draw the focused route on top, thicker, with full-size checkpoints.
  useEffect(() => {
    if (!map) return
    const focused = isFocused('id', focusedId)
    const cpFocused = isFocused('routeId', focusedId)
    map.setLayoutProperty('route-line', 'line-sort-key', ['case', focused, 2, ['get', 'recommended'], 1, 0])
    map.setLayoutProperty('route-casing', 'line-sort-key', ['case', focused, 2, ['get', 'recommended'], 1, 0])
    map.setPaintProperty('route-line', 'line-width', ['case', focused, 5.5, 3])
    map.setPaintProperty('route-line', 'line-opacity', ['case', focused, 1, 0.55])
    map.setPaintProperty('route-casing', 'line-width', ['case', focused, 9, 6])
    map.setLayoutProperty('checkpoints', 'circle-sort-key', ['case', cpFocused, 1, 0])
    map.setPaintProperty('checkpoints', 'circle-radius', ['case', cpFocused, 6.5, 3.5])
    map.setPaintProperty('checkpoints', 'circle-opacity', ['case', cpFocused, 1, 0.55])
    map.setPaintProperty('checkpoints', 'circle-stroke-opacity', ['case', cpFocused, 1, 0.55])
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

  // Selecting from the list pans to the checkpoint if it is off-screen.
  useEffect(() => {
    if (!map || !analysis || !selected) return
    const cp = analysis.routes.find((r) => r.id === selected.routeId)?.checkpoints[selected.index]
    if (cp && !map.getBounds().contains([cp.lng, cp.lat])) {
      map.easeTo({ center: [cp.lng, cp.lat], duration: reducedMotion() ? 0 : 600 })
    }
  }, [map, analysis, selected])

  const shown = hovered ?? selected
  const shownRoute = shown && analysis?.routes.find((r) => r.id === shown.routeId)
  const shownCp = shownRoute ? shownRoute.checkpoints[shown.index] : null
  const anchor = shownCp && map ? map.project([shownCp.lng, shownCp.lat]) : null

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
        <div className="card-anchor pointer-events-none absolute top-0 left-0 z-20" style={{ transform: `translate(${anchor.x}px, ${anchor.y}px)` }}>
          <CheckpointCard
            routeId={shownRoute.id}
            checkpoint={shownCp}
            onClose={!hovered && selected ? () => onSelect(null) : undefined}
          />
        </div>
      )}
    </div>
  )
}

export const RouteMap = memo(RouteMapImpl)
