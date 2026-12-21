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
    <span className="flex h-2 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
      {RISK_ORDER.map((key) =>
        miles[key] > 0 ? (
          <span key={key} className="h-full" style={{ width: `${(miles[key] / total) * 100}%`, background: RISK_COLOR[key] }} />
        ) : null,
      )}
    </span>
  )
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <span className="flex flex-col">
      <span className="font-mono text-[0.95rem] font-medium text-foreground">{value}</span>
      <span className="text-xs text-muted-foreground">{label}</span>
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
  const miles = route.summary.miles_by_risk
  const overrides = route.summary.load_override_count
  // Worst tier first: that is what a driver scans for.
  const tiers = [...RISK_ORDER].reverse()
  return (
    <button
      type="button"
      aria-pressed={focused}
      onClick={onFocus}
      className={cn(
        'flex w-full flex-col gap-3 rounded-lg border bg-card p-4 text-left text-card-foreground transition-colors duration-200',
        'hover:border-foreground/30 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
        focused && 'border-foreground/70 bg-accent',
        recommended && 'border-l-4 border-l-primary',
      )}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="text-base font-semibold">Route {route.id}</span>
        {recommended ? (
          <Badge variant={unsafe ? 'destructive' : 'default'} className="gap-1 uppercase tracking-wide">
            {unsafe ? <TriangleAlert aria-hidden="true" /> : <ShieldCheck aria-hidden="true" />}
            {unsafe ? 'Least exposure' : 'Recommended'}
          </Badge>
        ) : (
          <span className="font-mono text-sm text-muted-foreground">#{rank}</span>
        )}
      </span>

      <span className="flex flex-wrap gap-x-5 gap-y-2">
        <Stat value={formatMiles(route.distance_miles)} label="distance" />
        <Stat value={formatDuration(route.duration_s)} label="driving" />
        <Stat value={formatTime(route.arrival)} label="arrival" />
      </span>

      <RiskBar route={route} />

      <span className="flex flex-col gap-1 text-sm">
        {tiers.map((key) => (
          <span key={key} className={cn('flex items-center gap-2', miles[key] > 0 ? 'text-foreground' : 'text-muted-foreground')}>
            <span className="size-2.5 shrink-0 rounded-[2px]" style={{ background: RISK_COLOR[key] }} aria-hidden="true" />
            {RISK_LABEL[key]}
            <span className={cn('ml-auto font-mono', miles[key] > 0 && 'font-medium')}>{formatMiles(miles[key])}</span>
          </span>
        ))}
      </span>

      <span className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          Average risk <span className="font-mono font-medium text-foreground">{route.summary.average_risk.toFixed(2)}</span> / 5
        </span>
        {overrides > 0 && (
          <span className="flex items-center gap-1 text-amber-200">
            <Weight className="size-3.5" aria-hidden="true" />
            {overrides} checkpoint{overrides > 1 ? 's' : ''} raised by load weight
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
      <Alert variant={recommendation.unsafe ? 'destructive' : 'default'} className={cn(!recommendation.unsafe && 'border-primary/50 bg-primary/10')}>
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
