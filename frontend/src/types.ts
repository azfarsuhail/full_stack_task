export type RiskKey = 'low' | 'moderate' | 'high' | 'severe' | 'no_travel'

export interface Place {
  label: string
  lat: number
  lng: number
}

export interface PlaceQuery {
  label: string
  lat?: number
  lng?: number
}

export interface Checkpoint {
  index: number
  lat: number
  lng: number
  mile: number
  eta: string
  wind_mph: number
  gust_mph: number
  rain_in_hr: number
  snow_in_hr: number
  base_risk: RiskKey
  final_risk: RiskKey
  load_override: boolean
  override_reason: string | null
  drivers: Array<'wind' | 'rain' | 'snow'>
}

export interface RouteResult {
  id: string
  geometry: { type: 'LineString'; coordinates: [number, number][] }
  distance_miles: number
  duration_s: number
  arrival: string
  summary: {
    miles_by_risk: Record<RiskKey, number>
    average_risk: number
    load_override_count: number
  }
  checkpoints: Checkpoint[]
}

export interface Heatmap {
  start: string
  hours: number
  cell_deg: number
  points: [number, number][]
  intensity: number[][]
}

export interface Analysis {
  origin: Place
  destination: Place
  departure: string
  load_lb: number
  interval_miles: number
  recommendation: {
    route_id: string
    order: string[]
    reason: string
    unsafe: boolean
  }
  routes: RouteResult[]
  heatmap: Heatmap
}

export interface TripInput {
  origin: PlaceQuery
  destination: PlaceQuery
  departure: string
  load_lb: number
  interval_miles: 10 | 25 | 50
}
