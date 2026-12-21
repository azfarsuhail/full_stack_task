import { memo, useCallback, useRef, useState } from 'react'
import { ApiError, analyzeTrip } from './api'
import { CheckpointList } from './components/CheckpointList'
import { ForecastTimeline } from './components/ForecastTimeline'
import { RouteCards } from './components/RouteCards'
import { RouteMap, type Selection } from './components/RouteMap'
import { TripForm } from './components/TripForm'
import type { Analysis, TripInput } from './types'

// The timeline re-renders App on every animation frame; keep the sidebar out of that.
const Sidebar = memo(function Sidebar({
  analysis,
  loading,
  error,
  focusedId,
  selected,
  onSubmit,
  onFocus,
  onSelect,
}: {
  analysis: Analysis | null
  loading: boolean
  error: string | null
  focusedId: string
  selected: Selection | null
  onSubmit: (input: TripInput) => void
  onFocus: (id: string) => void
  onSelect: (selection: Selection | null) => void
}) {
  const focused = analysis?.routes.find((r) => r.id === focusedId)
  return (
    <aside className="sidebar">
      <header className="masthead">
        <h1>Weather-aware truck routing</h1>
        <p>Three routes, scored on forecast wind, rain and snow at the hour your truck reaches each point.</p>
      </header>
      <TripForm loading={loading} onSubmit={onSubmit} />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {loading && (
        <p className="loading" role="status">
          Routing, sampling checkpoints and pulling forecasts. Long trips take up to 15 seconds.
        </p>
      )}
      {!analysis && !loading && !error && (
        <p className="empty">Enter a trip to see three routes, their weather risk along the way, and which one to take.</p>
      )}
      {analysis && (
        <>
          <RouteCards analysis={analysis} focusedId={focusedId} onFocus={onFocus} />
          {focused && (
            <CheckpointList
              route={focused}
              selectedIndex={selected?.routeId === focused.id ? selected.index : null}
              onSelect={(index) => onSelect({ routeId: focused.id, index })}
            />
          )}
        </>
      )}
    </aside>
  )
})

export default function App() {
  const [analysis, setAnalysis] = useState<Analysis | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [focusedId, setFocusedId] = useState('')
  const [selected, setSelected] = useState<Selection | null>(null)
  const [hour, setHour] = useState(0)
  const inflight = useRef<AbortController | null>(null)

  const submit = useCallback(async (input: TripInput) => {
    inflight.current?.abort()
    const controller = new AbortController()
    inflight.current = controller
    setLoading(true)
    setError(null)
    try {
      const result = await analyzeTrip(input, controller.signal)
      setAnalysis(result)
      setFocusedId(result.recommendation.route_id)
      setSelected(null)
      setHour(0)
    } catch (err) {
      if (controller.signal.aborted) return
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.')
    } finally {
      if (inflight.current === controller) setLoading(false)
    }
  }, [])

  const focus = useCallback((id: string) => {
    setFocusedId(id)
    setSelected(null)
  }, [])

  const select = useCallback((selection: Selection | null) => {
    setSelected(selection)
    if (selection) setFocusedId(selection.routeId)
  }, [])

  return (
    <div className="app">
      <Sidebar
        analysis={analysis}
        loading={loading}
        error={error}
        focusedId={focusedId}
        selected={selected}
        onSubmit={submit}
        onFocus={focus}
        onSelect={select}
      />
      <main className="stage">
        <RouteMap
          analysis={analysis}
          focusedId={focusedId}
          hour={hour}
          selected={selected}
          onFocusRoute={focus}
          onSelect={select}
        />
        {analysis && (
          <ForecastTimeline start={analysis.heatmap.start} maxHour={analysis.heatmap.hours} hour={hour} onChange={setHour} />
        )}
      </main>
    </div>
  )
}
