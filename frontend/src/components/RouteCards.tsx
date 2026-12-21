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
    <span className="risk-bar" aria-hidden="true">
      {RISK_ORDER.map((key) =>
        miles[key] > 0 ? (
          <span key={key} style={{ width: `${(miles[key] / total) * 100}%`, background: RISK_COLOR[key] }} />
        ) : null,
      )}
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
  // Worst tier first: that is what a driver scans for.
  const tiers = [...RISK_ORDER].reverse()
  return (
    <button
      type="button"
      className={`route-card${focused ? ' is-focused' : ''}${recommended ? ' is-recommended' : ''}`}
      aria-pressed={focused}
      onClick={onFocus}
    >
      <span className="route-card-head">
        <span className="route-name">Route {route.id}</span>
        {recommended ? (
          <span className={`badge${unsafe ? ' is-unsafe' : ''}`}>{unsafe ? 'Least exposure' : 'Recommended'}</span>
        ) : (
          <span className="rank">#{rank}</span>
        )}
      </span>
      <span className="route-stats">
        <span><b>{formatMiles(route.distance_miles)}</b> distance</span>
        <span><b>{formatDuration(route.duration_s)}</b> driving</span>
        <span><b>{formatTime(route.arrival)}</b> arrival</span>
      </span>
      <RiskBar route={route} />
      <span className="tier-table">
        {tiers.map((key) => (
          <span key={key} className={miles[key] > 0 ? 'tier' : 'tier is-zero'}>
            <i style={{ background: RISK_COLOR[key] }} aria-hidden="true" />
            {RISK_LABEL[key]}
            <b>{formatMiles(miles[key])}</b>
          </span>
        ))}
      </span>
      <span className="route-foot">
        <span>Average risk <b>{route.summary.average_risk.toFixed(2)}</b> / 5</span>
        {route.summary.load_override_count > 0 && (
          <span className="override-note">
            {route.summary.load_override_count} checkpoint{route.summary.load_override_count > 1 ? 's' : ''} raised by load weight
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
    <section className="results" aria-labelledby="results-heading">
      <h2 id="results-heading">Route comparison</h2>
      <p className={`verdict${recommendation.unsafe ? ' is-unsafe' : ''}`} role="status">
        {recommendation.reason}
      </p>
      <div className="route-list">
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
