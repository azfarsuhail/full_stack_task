import type { FeatureCollection } from 'geojson'
import type { ExpressionSpecification } from 'maplibre-gl'
import { RISK_COLOR } from '../risk'
import type { Analysis, Heatmap, RouteResult } from '../types'
import { bearingDeg } from './camera'

// Route highlight matches the UI primary (tracking blue), brightened for thin lines on a dark map.
export const ACCENT = '#4f8ef7'

export function routesGeoJSON(analysis: Analysis): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: analysis.routes.map((route) => ({
      type: 'Feature',
      properties: { id: route.id, recommended: route.id === analysis.recommendation.route_id },
      geometry: route.geometry,
    })),
  }
}

export function checkpointsGeoJSON(analysis: Analysis): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: analysis.routes.flatMap((route) =>
      route.checkpoints.map((cp) => ({
        type: 'Feature' as const,
        properties: { routeId: route.id, index: cp.index, risk: cp.final_risk, override: cp.load_override },
        geometry: { type: 'Point' as const, coordinates: [cp.lng, cp.lat] },
      })),
    ),
  }
}

/** Each grid point carries all 49 hourly intensities, so scrubbing only swaps a paint expression. */
export function heatmapGeoJSON(heatmap: Heatmap): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: heatmap.points.map((coordinates, i) => {
      const properties: Record<string, number> = {}
      heatmap.intensity[i].forEach((value, hour) => {
        properties[`h${hour}`] = value
      })
      return { type: 'Feature', properties, geometry: { type: 'Point', coordinates } }
    }),
  }
}

/** Blend the two surrounding hours so the overlay moves continuously between forecast steps. */
export function heatmapWeight(hour: number, maxHour: number): ExpressionSpecification {
  const lower = Math.min(Math.floor(hour), maxHour)
  const upper = Math.min(lower + 1, maxHour)
  const t = hour - lower
  if (t < 0.001 || lower === upper) return ['get', `h${lower}`]
  return ['+', ['*', ['get', `h${lower}`], 1 - t], ['*', ['get', `h${upper}`], t]]
}

/**
 * Radius tracks the grid cell size in screen pixels so neighbouring points
 * blend into a continuous band at every zoom level.
 */
export function heatmapRadius(cellDeg: number): ExpressionSpecification {
  const atZoom0 = cellDeg * (512 / 360) * 1.6
  return ['interpolate', ['exponential', 2], ['zoom'], 0, atZoom0, 16, atZoom0 * 2 ** 16]
}

/**
 * MapLibre's kernel peaks near 0.4 x weight; with neighbouring grid cells
 * overlapping, 1.6 brings rendered density back to the backend intensity.
 * Calibrated by rendering uniform weights of 0.25 / 0.5 / 0.75 / 1 and checking
 * they come out as the Moderate / High / Severe / No Travel colours.
 */
export const HEATMAP_INTENSITY = 1.6

// Density maps onto the same tier edges as the backend intensity (0.25 per tier).
// Same tier stops in both themes; the light basemap needs stronger alpha for the wash to read.
export function heatmapColor(theme: 'dark' | 'light'): ExpressionSpecification {
  const [m, h, s, n] = theme === 'dark' ? [0.45, 0.6, 0.7, 0.8] : [0.6, 0.72, 0.8, 0.88]
  return [
    'interpolate',
    ['linear'],
    ['heatmap-density'],
    0, 'rgba(0,0,0,0)',
    0.12, 'rgba(63,185,80,0)',
    0.25, hexAlpha(RISK_COLOR.moderate, m),
    0.5, hexAlpha(RISK_COLOR.high, h),
    0.75, hexAlpha(RISK_COLOR.severe, s),
    1, hexAlpha(RISK_COLOR.no_travel, n),
  ]
}

function hexAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`
}

export const RISK_MATCH: ExpressionSpecification = [
  'match',
  ['get', 'risk'],
  'low', RISK_COLOR.low,
  'moderate', RISK_COLOR.moderate,
  'high', RISK_COLOR.high,
  'severe', RISK_COLOR.severe,
  'no_travel', RISK_COLOR.no_travel,
  '#888',
]

// Non-recommended routes: light grey on the dark basemap, slate on the light one.
export function routeColor(theme: 'dark' | 'light'): ExpressionSpecification {
  return ['case', ['get', 'recommended'], ACCENT, theme === 'dark' ? '#aeb9c2' : '#52525b']
}

export function isFocused(key: string, focusedId: string): ExpressionSpecification {
  return ['==', ['get', key], focusedId]
}

const cumulativeCache = new WeakMap<RouteResult, number[]>()

function cumulativeMiles(route: RouteResult): number[] {
  let cum = cumulativeCache.get(route)
  if (!cum) {
    const coords = route.geometry.coordinates
    cum = [0]
    for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + haversineMiles(coords[i - 1], coords[i]))
    cumulativeCache.set(route, cum)
  }
  return cum
}

function haversineMiles([lng1, lat1]: [number, number], [lng2, lat2]: [number, number]): number {
  const rad = Math.PI / 180
  const h =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2
  return 2 * 3958.76 * Math.asin(Math.sqrt(h))
}

/** Mile marker at a moment, interpolated between checkpoint ETAs. */
function mileAt(route: RouteResult, at: number): number {
  const cps = route.checkpoints
  const times = cps.map((cp) => Date.parse(cp.eta))
  if (at <= times[0]) return 0
  for (let i = 1; i < cps.length; i++) {
    if (at <= times[i]) {
      const t = (at - times[i - 1]) / (times[i] - times[i - 1] || 1)
      return cps[i - 1].mile + (cps[i].mile - cps[i - 1].mile) * t
    }
  }
  return route.distance_miles
}

/** Point at `miles` along the display geometry (clamped to the ends). */
function coordAtMiles(route: RouteResult, miles: number): [number, number] {
  const coords = route.geometry.coordinates
  const cum = cumulativeMiles(route)
  const target = Math.min(Math.max(miles, 0), cum[cum.length - 1])
  let lo = 0
  let hi = cum.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (cum[mid] <= target) lo = mid
    else hi = mid
  }
  const t = (target - cum[lo]) / (cum[hi] - cum[lo] || 1)
  return [coords[lo][0] + (coords[hi][0] - coords[lo][0]) * t, coords[lo][1] + (coords[hi][1] - coords[lo][1]) * t]
}

const HEADING_WINDOW_MILES = 0.5

/**
 * Truck position and heading on the road at a moment in time. Heading is the bearing across a
 * short window around the truck, so it turns smoothly through bends instead of snapping at vertices.
 */
export function positionAt(route: RouteResult, at: number): { coord: [number, number]; heading: number } {
  const cum = cumulativeMiles(route)
  // The display geometry is simplified, so scale its length to the true route distance.
  const target = (mileAt(route, at) / (route.distance_miles || 1)) * cum[cum.length - 1]
  const behind = coordAtMiles(route, target - HEADING_WINDOW_MILES)
  const ahead = coordAtMiles(route, target + HEADING_WINDOW_MILES)
  return { coord: coordAtMiles(route, target), heading: bearingDeg(behind, ahead) }
}
