// Sources and layers this app draws on top of the basemap, and how focus changes them.
import type { FeatureCollection } from 'geojson'
import type { ExpressionSpecification, FilterSpecification, Map as MapLibre } from 'maplibre-gl'
import { HEATMAP_INTENSITY, heatmapColor, RISK_MATCH, isFocused, routeColor } from './layers'

export const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] }
export const SOURCES = ['heat', 'routes', 'checkpoints'] as const
/** Layers that respond to the pointer: wide invisible route hit-lines and checkpoint dots. */
export const INTERACTIVE_LAYERS = ['route-hit', 'checkpoints'] as const

/** Colours that must contrast with the basemap flip with the theme. */
const THEMED = {
  dark: { casing: '#05080a', markerEdge: '#05080a', overrideEdge: '#ffffff' },
  light: { casing: '#ffffff', markerEdge: '#ffffff', overrideEdge: '#0b0b0d' },
} as const

/** Add our sources and layers. Safe to call again after a basemap swap (setStyle drops them). */
export function addAppLayers(map: MapLibre, theme: 'dark' | 'light') {
  if (map.getSource('routes')) return
  const c = THEMED[theme]
  // Heatmap and routes sit under place labels so city names stay readable.
  const firstLabel = map.getStyle().layers.find((l) => l.type === 'symbol')?.id
  for (const id of SOURCES) map.addSource(id, { type: 'geojson', data: EMPTY })

  map.addLayer(
    {
      id: 'heat',
      type: 'heatmap',
      source: 'heat',
      paint: { 'heatmap-weight': 0, 'heatmap-intensity': HEATMAP_INTENSITY, 'heatmap-color': heatmapColor(theme), 'heatmap-opacity': 0.9 },
    },
    firstLabel,
  )
  map.addLayer(
    {
      id: 'route-casing',
      type: 'line',
      source: 'routes',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': c.casing, 'line-width': 7, 'line-opacity': 0.7 },
    },
    firstLabel,
  )
  map.addLayer(
    {
      id: 'route-line',
      type: 'line',
      source: 'routes',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': routeColor(theme), 'line-width': 3, 'line-opacity': 0.6 },
    },
    firstLabel,
  )
  map.addLayer(
    { id: 'route-hit', type: 'line', source: 'routes', paint: { 'line-color': '#000', 'line-width': 18, 'line-opacity': 0 } },
    firstLabel,
  )
  map.addLayer({
    id: 'checkpoints',
    type: 'circle',
    source: 'checkpoints',
    paint: {
      'circle-color': RISK_MATCH,
      'circle-stroke-color': ['case', ['get', 'override'], c.overrideEdge, c.markerEdge],
      'circle-stroke-width': ['case', ['get', 'override'], 2.5, 1.5],
      'circle-radius': 4,
    },
  })
  // Electric Blue halo + ring around the selected checkpoint, distinct from the white load-override border,
  // so its card can be matched to a dot even when the card is pinned away from it.
  map.addLayer({
    id: 'checkpoint-selected-halo',
    type: 'circle',
    source: 'checkpoints',
    filter: NOTHING,
    paint: { 'circle-radius': 18, 'circle-color': SELECTED_BLUE, 'circle-opacity': 0.22, 'circle-blur': 0.4 },
  })
  map.addLayer({
    id: 'checkpoint-selected',
    type: 'circle',
    source: 'checkpoints',
    filter: NOTHING,
    paint: { 'circle-radius': 12, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': SELECTED_BLUE, 'circle-stroke-width': 3 },
  })
}

const SELECTED_BLUE = '#3b82f6'

const NOTHING: FilterSpecification = ['==', ['get', 'index'], -1]

export function highlightCheckpoint(map: MapLibre, selection: { routeId: string; index: number } | null) {
  const filter: FilterSpecification = selection
    ? ['all', ['==', ['get', 'routeId'], selection.routeId], ['==', ['get', 'index'], selection.index]]
    : NOTHING
  for (const layer of ['checkpoint-selected-halo', 'checkpoint-selected']) map.setFilter(layer, filter)
}

/** Draw the focused route on top and thicker, with full-size checkpoints; dim the rest. */
export function applyFocus(map: MapLibre, focusedId: string) {
  const route = isFocused('id', focusedId)
  const checkpoint = isFocused('routeId', focusedId)
  const order: ExpressionSpecification = ['case', route, 2, ['get', 'recommended'], 1, 0]
  map.setLayoutProperty('route-line', 'line-sort-key', order)
  map.setLayoutProperty('route-casing', 'line-sort-key', order)
  map.setPaintProperty('route-line', 'line-width', ['case', route, 5.5, 3])
  map.setPaintProperty('route-line', 'line-opacity', ['case', route, 1, 0.55])
  map.setPaintProperty('route-casing', 'line-width', ['case', route, 9, 6])
  map.setLayoutProperty('checkpoints', 'circle-sort-key', ['case', checkpoint, 1, 0])
  map.setPaintProperty('checkpoints', 'circle-radius', ['case', checkpoint, 6.5, 3.5])
  map.setPaintProperty('checkpoints', 'circle-opacity', ['case', checkpoint, 1, 0.55])
  map.setPaintProperty('checkpoints', 'circle-stroke-opacity', ['case', checkpoint, 1, 0.55])
}
