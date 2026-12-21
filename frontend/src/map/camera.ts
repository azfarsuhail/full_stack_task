import { MercatorCoordinate, type Map as MapLibre } from 'maplibre-gl'

export type Coord = [number, number]
export interface Padding {
  top: number
  right: number
  bottom: number
  left: number
}

/**
 * Direction from a to b on the (Web Mercator) map, in degrees clockwise from north.
 * This is the straight line on screen, so rotating the map by it puts b exactly above a.
 * (A great-circle bearing would leave b several degrees off vertical on long trips.)
 */
export function bearingDeg(a: Coord, b: Coord): number {
  const p = MercatorCoordinate.fromLngLat(a)
  const q = MercatorCoordinate.fromLngLat(b)
  return ((Math.atan2(q.x - p.x, p.y - q.y) * 180) / Math.PI + 360) % 360 // Mercator y grows southward
}

/**
 * Camera that fits every coordinate inside the padded viewport at `bearing`.
 *
 * MapLibre's fitBounds with a bearing fits only two corners of a north-aligned box, which can
 * clip a rotated route. Here every point is rotated into screen orientation (Mercator, y down),
 * the rotated extent decides the zoom, and the unrotated box centre plus a padding offset
 * decides where the camera looks.
 */
export function cameraForRoute(map: MapLibre, coords: Coord[], bearing: number, pad: Padding) {
  const a = (-bearing * Math.PI) / 180
  const cos = Math.cos(a)
  const sin = Math.sin(a)
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const c of coords) {
    const m = MercatorCoordinate.fromLngLat(c)
    const x = m.x * cos - m.y * sin
    const y = m.x * sin + m.y * cos
    minX = Math.min(minX, x); maxX = Math.max(maxX, x)
    minY = Math.min(minY, y); maxY = Math.max(maxY, y)
  }
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  const center = new MercatorCoordinate(cx * cos + cy * sin, -cx * sin + cy * cos).toLngLat()

  const { clientWidth: w, clientHeight: h } = map.getContainer()
  // Pixels per Mercator unit that fit both rotated extents; world size is 512 * 2^zoom px.
  const scale = Math.min((w - pad.left - pad.right) / Math.max(maxX - minX, 1e-9), (h - pad.top - pad.bottom) / Math.max(maxY - minY, 1e-9))
  const zoom = Math.min(Math.log2(scale / 512), map.getMaxZoom())
  return { center, zoom, bearing, offset: [(pad.left - pad.right) / 2, (pad.top - pad.bottom) / 2] as [number, number] }
}

export const WORLD_BOUNDS: [Coord, Coord] = [[-180, -85], [180, 85]]

/** Lowest zoom at which the single world still covers the viewport's diagonal (any rotation, centred). */
export function diagonalMinZoom(map: MapLibre): number {
  const { clientWidth: w, clientHeight: h } = map.getContainer()
  return Math.log2(Math.hypot(w, h) / 512)
}

/**
 * Panning limits while the map is rotated: the trip's box with a wide margin, kept inside the world.
 * MapLibre's maxBounds assumes an unrotated viewport; keeping a rotated view near the trip stops its
 * corners from reaching past the poles or the antimeridian.
 */
export function tripBounds(coords: Coord[]): [Coord, Coord] {
  let w = 180, s = 85, e = -180, n = -85
  for (const [lng, lat] of coords) { w = Math.min(w, lng); e = Math.max(e, lng); s = Math.min(s, lat); n = Math.max(n, lat) }
  return [[Math.max(w - 25, -180), Math.max(s - 15, -85)], [Math.min(e + 25, 180), Math.min(n + 15, 85)]]
}
