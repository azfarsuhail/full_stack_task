import { ShieldCheck, TriangleAlert, Weight } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { cn, fieldLabel } from '@/lib/utils'
import { RISK_COLOR, RISK_LABEL, RISK_ORDER, formatDuration, formatMiles, formatTime } from '../risk'
import type { Analysis, RouteResult } from '../types'

interface Props {
  analysis: Analysis
  focusedId: string
  onFocus: (id: string) => void
}

function RiskBar({ route }: { route: RouteResult }) {
  const miles = route.summary.miles_by_risk
  const total = route.distance_miles || 1
  return (
    <span className="flex h-2.5 w-full gap-px overflow-hidden rounded-full bg-muted" aria-hidden="true">
      {RISK_ORDER.map((key) =>
        miles[key] > 0 ? (
          <span key={key} className="h-full" style={{ width: `${(miles[key] / total) * 100}%`, background: RISK_COLOR[key] }} />
        ) : null,
      )}
    </span>
  )
}

/** Miles in every tier, worst first, as a compact five-column strip. */
function TierGrid({ route }: { route: RouteResult }) {
  const miles = route.summary.miles_by_risk
  return (
    <span className="grid grid-cols-5 gap-1">
      {[...RISK_ORDER].reverse().map((key) => (
        <span key={key} className={cn('flex flex-col gap-0.5', miles[key] > 0 ? 'text-foreground' : 'text-muted-foreground')}>
          <span className="flex items-center gap-1 text-[0.68rem] font-medium whitespace-nowrap text-muted-foreground">
            <span className="size-1.5 shrink-0 rounded-full" style={{ background: RISK_COLOR[key] }} aria-hidden="true" />
            {RISK_LABEL[key]}
          </span>
          <span className={cn('font-mono text-xs whitespace-nowrap', miles[key] > 0 && 'font-semibold')}>{formatMiles(miles[key])}</span>
        </span>
      ))}
    </span>
  )
}

function RouteCard({ route, rank, recommended, unsafe, focused, onFocus }: {
  route: RouteResult
  rank: number
  recommended: boolean
  unsafe: boolean
  focused: boolean
  onFocus: () => void
}) {
  const overrides = route.summary.load_override_count
  return (
    <button
      type="button"
      aria-pressed={focused}
      onClick={onFocus}
      className={cn(
        'flex w-full flex-col gap-3 rounded-xl border bg-secondary/60 p-4 text-left text-card-foreground transition-colors duration-200',
        'hover:border-foreground/25 hover:bg-secondary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
        focused && 'border-ring/70 bg-secondary ring-1 ring-ring/40',
      )}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-muted-foreground">Route {route.id}</span>
        {recommended ? (
          <Badge variant={unsafe ? 'destructive' : 'default'} className="h-6 gap-1 rounded-full px-2.5 text-[0.7rem] font-semibold">
            {unsafe ? <TriangleAlert aria-hidden="true" /> : <ShieldCheck aria-hidden="true" />}
            {unsafe ? 'Least exposure' : 'Recommended'}
          </Badge>
        ) : (
          <span className="font-mono text-xs text-muted-foreground">#{rank}</span>
        )}
      </span>

      <span className="flex flex-col">
        <span className="text-2xl leading-tight font-bold tracking-tight">{formatDuration(route.duration_s)}</span>
        <span className="text-sm text-muted-foreground">
          {formatMiles(route.distance_miles)} · arrives {formatTime(route.arrival)}
        </span>
      </span>

      <RiskBar route={route} />
      <TierGrid route={route} />

      <span className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          Average risk <span className="font-mono font-semibold text-foreground">{route.summary.average_risk.toFixed(2)}</span> / 5
        </span>
        {overrides > 0 && (
          <span className="flex items-center gap-1 text-amber-700 dark:text-amber-200">
            <Weight className="size-3.5" aria-hidden="true" />
            {overrides} raised by load
          </span>
        )}
      </span>
    </button>
  )
}

export function RouteCards({ analysis, focusedId, onFocus }: Props) {
  const { recommendation } = analysis
  const byId = new Map(analysis.routes.map((r) => [r.id, r]))
  return (
    <section className="flex flex-col gap-3" aria-labelledby="results-heading">
      <h2 id="results-heading" className={fieldLabel}>
        Route comparison
      </h2>
      <Alert variant={recommendation.unsafe ? 'destructive' : 'default'} className={cn('rounded-xl', !recommendation.unsafe && 'border-primary/40 bg-primary/10')}>
        {recommendation.unsafe ? <TriangleAlert aria-hidden="true" /> : <ShieldCheck aria-hidden="true" className="text-primary" />}
        <AlertDescription role="status" className="text-foreground">
          {recommendation.reason}
        </AlertDescription>
      </Alert>
      <div className="flex flex-col gap-2.5">
        {recommendation.order.map((id, i) => {
          const route = byId.get(id)
          if (!route) return null
          return (
            <RouteCard
              key={id}
              route={route}
              rank={i + 1}
              recommended={id === recommendation.route_id}
              unsafe={recommendation.unsafe}
              focused={id === focusedId}
              onFocus={() => onFocus(id)}
            />
          )
        })}
      </div>
    </section>
  )
}
