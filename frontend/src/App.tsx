import { CircleAlert, Loader2, Moon, RotateCcw, Sun, Truck } from 'lucide-react'
import { memo, useCallback, useRef, useState } from 'react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ApiError, analyzeTrip } from './api'
import { type Theme, useTheme } from './hooks/useTheme'
import { GUTTER, PANEL_WIDTH, isNarrow, prefersReducedMotion } from './layout'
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
  onRetry,
  onFocus,
  onSelect,
  theme,
  onToggleTheme,
}: {
  analysis: Analysis | null
  loading: boolean
  error: string | null
  focusedId: string
  selected: Selection | null
  onSubmit: (input: TripInput) => void
  onRetry: () => void
  onFocus: (id: string) => void
  onSelect: (selection: Selection | null) => void
  theme: Theme
  onToggleTheme: () => void
}) {
  const focused = analysis?.routes.find((r) => r.id === focusedId)
  return (
    <aside
      // Desktop: a floating card over the full-bleed map that scrolls inside itself. Phones: stacked, full width.
      style={{ '--panel-w': `${PANEL_WIDTH}px`, '--gutter': `${GUTTER}px` } as React.CSSProperties}
      className="relative z-20 flex flex-col gap-5 bg-card px-5 pt-5 pb-8 min-[901px]:absolute min-[901px]:top-(--gutter) min-[901px]:left-(--gutter) min-[901px]:max-h-[calc(100dvh-var(--gutter)*2)] min-[901px]:w-(--panel-w) min-[901px]:overflow-y-auto min-[901px]:rounded-2xl min-[901px]:border min-[901px]:bg-background/90 min-[901px]:pb-5 min-[901px]:shadow-2xl min-[901px]:shadow-black/10 min-[901px]:dark:shadow-black/50 min-[901px]:backdrop-blur-md"
    >
      <header className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground" aria-hidden="true">
          <Truck className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-lg leading-tight font-bold tracking-tight">Weather-aware routing</h1>
          <p className="text-sm text-muted-foreground">Forecast risk at the hour your truck arrives.</p>
        </div>
        <Button
          variant="outline"
          size="icon"
          className="size-11 shrink-0 rounded-full"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {theme === 'dark' ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
        </Button>
      </header>
      <TripForm loading={loading} onSubmit={onSubmit} />
      {error && (
        <Alert variant="destructive" className="rounded-xl">
          <CircleAlert aria-hidden="true" />
          <AlertDescription className="flex flex-col items-start gap-2.5">
            <span>{error}</span>
            <Button variant="outline" size="sm" className="h-9" onClick={onRetry}>
              <RotateCcw aria-hidden="true" />
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {loading && (
        // shadcn's Alert defaults to role="alert"; progress is polite status, not an interruption.
        <Alert role="status" className="rounded-xl border-primary/40">
          <Loader2 className="animate-spin text-primary" aria-hidden="true" />
          <AlertDescription className="text-foreground">
            Routing, sampling checkpoints and pulling forecasts. Long trips take up to 15 seconds.
          </AlertDescription>
        </Alert>
      )}
      {!analysis && !loading && !error && (
        <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
          Enter a trip to see three routes, their weather risk along the way, and which one to take.
        </p>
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
  const inflight = useRef(false)
  const lastInput = useRef<TripInput | null>(null)
  const { theme, toggle: toggleTheme } = useTheme()

  const submit = useCallback(async (input: TripInput) => {
    // One analysis at a time. A ref, not state, so a double click or Enter before the
    // re-render cannot start a second request (aborting would not stop server-side API use).
    if (inflight.current) return
    inflight.current = true
    lastInput.current = input
    setLoading(true)
    setError(null)
    try {
      const result = await analyzeTrip(input)
      setAnalysis(result)
      // On phones the map moves above the form once there are results; bring it into view.
      if (isNarrow()) window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
      setFocusedId(result.recommendation.route_id)
      setSelected(null)
      setHour(0)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.')
    } finally {
      inflight.current = false
      setLoading(false)
    }
  }, [])

  const retry = useCallback(() => {
    if (lastInput.current) submit(lastInput.current)
  }, [submit])

  const focus = useCallback((id: string) => {
    setFocusedId(id)
    setSelected(null)
  }, [])

  const select = useCallback((selection: Selection | null) => {
    setSelected(selection)
    if (selection) setFocusedId(selection.routeId)
  }, [])

  return (
    <div className="relative flex flex-col bg-background min-[901px]:h-dvh min-[901px]:overflow-hidden">
      <Sidebar
        analysis={analysis}
        loading={loading}
        error={error}
        focusedId={focusedId}
        selected={selected}
        onSubmit={submit}
        onRetry={retry}
        onFocus={focus}
        onSelect={select}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
      {/* Phones: form first until there is something to show on the map, then the map leads. */}
      <main className={cn('relative min-[901px]:absolute min-[901px]:inset-0', analysis && 'max-[900px]:order-first')}>
        <RouteMap
          theme={theme}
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
