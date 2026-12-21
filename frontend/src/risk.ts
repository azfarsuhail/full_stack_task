import type { RiskKey } from './types'

export const RISK_ORDER: RiskKey[] = ['low', 'moderate', 'high', 'severe', 'no_travel']

export const RISK_LABEL: Record<RiskKey, string> = {
  low: 'Low',
  moderate: 'Moderate',
  high: 'High',
  severe: 'Severe',
  no_travel: 'No Travel',
}

// One scale for markers, mile bars and the heatmap ramp, so a colour means the same tier everywhere.
export const RISK_COLOR: Record<RiskKey, string> = {
  low: '#3fb950',
  moderate: '#e3c341',
  high: '#f0883e',
  severe: '#e5484d',
  no_travel: '#8f0f24',
}

const timeFormat = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
})

const clockFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const weekdayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'short' })

/** Time and weekday separately, for compact stacked table cells. */
export function formatClock(iso: string): { time: string; day: string } {
  const d = new Date(iso)
  return { time: clockFormat.format(d), day: weekdayFormat.format(d) }
}

export function formatTime(iso: string | Date): string {
  return timeFormat.format(typeof iso === 'string' ? new Date(iso) : iso)
}

export function formatDuration(seconds: number): string {
  const minutes = Math.round(seconds / 60)
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h ? `${h} h ${m.toString().padStart(2, '0')} min` : `${m} min`
}

export function formatMiles(miles: number): string {
  return `${Math.round(miles).toLocaleString()} mi`
}
