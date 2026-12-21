import type { Analysis, Place, TripInput } from './types'

const BASE = import.meta.env.VITE_API_BASE_URL ?? ''

export class ApiError extends Error {}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${BASE}${path}`, init)
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    throw new ApiError('Cannot reach the server. Check that the API is running.')
  }
  const body = await response.json().catch(() => null)
  if (!response.ok) throw new ApiError(errorMessage(body, response.status))
  return body as T
}

function errorMessage(body: unknown, status: number): string {
  if (body && typeof body === 'object') {
    const record = body as Record<string, unknown>
    if (typeof record.detail === 'string') return record.detail
    // DRF validation errors: { field: ["message"] } or nested { origin: { lat: [...] } }
    const first = Object.entries(record)[0]
    if (first) {
      const [field, value] = first
      const text = JSON.stringify(value).replace(/[[\]{}"]/g, ' ').replace(/\s+/g, ' ').trim()
      return `${field.replace('_', ' ')}: ${text}`
    }
  }
  return status >= 500 ? 'The server hit an error. Try again.' : `Request failed (${status}).`
}

export function analyzeTrip(input: TripInput, signal?: AbortSignal): Promise<Analysis> {
  return request<Analysis>('/api/routes/analyze/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    signal,
  })
}

export async function searchPlaces(query: string, signal?: AbortSignal): Promise<Place[]> {
  const data = await request<{ results: Place[] }>(`/api/geocode/?q=${encodeURIComponent(query)}`, { signal })
  return data.results
}
