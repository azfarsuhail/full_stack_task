import { RISK_COLOR, RISK_LABEL, formatTime } from '../risk'
import type { RouteResult } from '../types'

interface Props {
  route: RouteResult
  selectedIndex: number | null
  onSelect: (index: number) => void
}

export function CheckpointList({ route, selectedIndex, onSelect }: Props) {
  return (
    <section className="checkpoints" aria-labelledby="checkpoints-heading">
      <h2 id="checkpoints-heading">
        Route {route.id} checkpoints <span className="muted">({route.checkpoints.length})</span>
      </h2>
      <table>
        <thead>
          <tr>
            <th scope="col">Mile</th>
            <th scope="col">ETA</th>
            <th scope="col">Wind</th>
            <th scope="col">Rain</th>
            <th scope="col">Snow</th>
            <th scope="col">Risk</th>
          </tr>
        </thead>
        <tbody>
          {route.checkpoints.map((cp) => (
            <tr
              key={cp.index}
              className={cp.index === selectedIndex ? 'is-selected' : undefined}
              tabIndex={0}
              aria-current={cp.index === selectedIndex ? 'true' : undefined}
              onClick={() => onSelect(cp.index)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onSelect(cp.index)
                }
              }}
            >
              <td>{Math.round(cp.mile)}</td>
              <td>{formatTime(cp.eta)}</td>
              <td>{cp.wind_mph.toFixed(0)}</td>
              <td>{cp.rain_in_hr.toFixed(2)}</td>
              <td>{cp.snow_in_hr.toFixed(2)}</td>
              <td>
                <span className="risk-cell">
                  <i style={{ background: RISK_COLOR[cp.final_risk] }} aria-hidden="true" />
                  {RISK_LABEL[cp.final_risk]}
                  {cp.load_override && <abbr title={cp.override_reason ?? 'Raised by load weight'}>LOAD</abbr>}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="table-note">Wind in mph, rain and snow in inches per hour, at the truck's ETA.</p>
    </section>
  )
}
