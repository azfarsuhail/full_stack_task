import { RISK_COLOR, RISK_LABEL, formatTime } from '../risk'
import type { Checkpoint } from '../types'

interface Props {
  routeId: string
  checkpoint: Checkpoint
  onClose?: () => void
}

export function CheckpointCard({ routeId, checkpoint: cp, onClose }: Props) {
  const raised = cp.load_override
  return (
    <div className="checkpoint-card" role="dialog" aria-label={`Route ${routeId}, mile ${cp.mile}`}>
      <div className="cc-head">
        <span className={`cc-risk is-${cp.final_risk}`} style={{ background: RISK_COLOR[cp.final_risk] }}>
          {RISK_LABEL[cp.final_risk]}
        </span>
        <span className="cc-title">
          Route {routeId} · mile {Math.round(cp.mile)}
        </span>
        {onClose && (
          <button type="button" className="cc-close" onClick={onClose} aria-label="Close checkpoint details">
            ×
          </button>
        )}
      </div>
      <dl className="cc-grid">
        <dt>ETA</dt>
        <dd>{formatTime(cp.eta)}</dd>
        <dt>Wind</dt>
        <dd className={cp.drivers.includes('wind') ? 'is-driver' : undefined}>
          {cp.wind_mph.toFixed(0)} mph <small>gusts {cp.gust_mph.toFixed(0)}</small>
        </dd>
        <dt>Rain</dt>
        <dd className={cp.drivers.includes('rain') ? 'is-driver' : undefined}>{cp.rain_in_hr.toFixed(2)} in/hr</dd>
        <dt>Snow</dt>
        <dd className={cp.drivers.includes('snow') ? 'is-driver' : undefined}>{cp.snow_in_hr.toFixed(2)} in/hr</dd>
      </dl>
      {raised && (
        <p className="cc-override">
          Load weight raised this from {RISK_LABEL[cp.base_risk]} to {RISK_LABEL[cp.final_risk]}. {cp.override_reason}
        </p>
      )}
    </div>
  )
}
