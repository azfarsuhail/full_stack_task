import { Weight, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { RISK_LABEL, formatTime } from '../risk'
import type { Checkpoint } from '../types'
import { RiskBadge } from './RiskBadge'

interface Props {
  routeId: string
  checkpoint: Checkpoint
  /** Sit below the anchor point instead of above it (for markers near the top of the map). */
  below?: boolean
  onClose?: () => void
}

export function CheckpointCard({ routeId, checkpoint: cp, below = false, onClose }: Props) {
  const driver = (name: Checkpoint['drivers'][number]) => cn(cp.drivers.includes(name) && 'font-semibold text-foreground')
  return (
    <div
      role="dialog"
      aria-label={`Route ${routeId}, mile ${cp.mile}`}
      className={cn(
        'w-[260px] -translate-x-1/2 rounded-lg border bg-popover p-3 text-popover-foreground shadow-xl',
        below ? 'translate-y-3.5' : '-translate-y-[calc(100%+14px)]',
      )}
    >
      <div className="mb-2.5 flex items-center gap-2">
        <RiskBadge risk={cp.final_risk} />
        <span className="text-sm font-semibold">
          Route {routeId} · mile {Math.round(cp.mile)}
        </span>
        {onClose && (
          <Button
            variant="ghost"
            size="icon"
            className="pointer-events-auto ml-auto size-8 text-muted-foreground"
            onClick={onClose}
            aria-label="Close checkpoint details"
          >
            <X />
          </Button>
        )}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">ETA</dt>
        <dd className="font-mono">{formatTime(cp.eta)}</dd>
        <dt className="text-muted-foreground">Wind</dt>
        <dd className={cn('font-mono', driver('wind'))}>
          {cp.wind_mph.toFixed(0)} mph <span className="font-normal text-muted-foreground">gusts {cp.gust_mph.toFixed(0)}</span>
        </dd>
        <dt className="text-muted-foreground">Rain</dt>
        <dd className={cn('font-mono', driver('rain'))}>{cp.rain_in_hr.toFixed(2)} in/hr</dd>
        <dt className="text-muted-foreground">Snow</dt>
        <dd className={cn('font-mono', driver('snow'))}>{cp.snow_in_hr.toFixed(2)} in/hr</dd>
      </dl>
      {cp.load_override && (
        <p className="mt-2.5 flex gap-2 rounded-md border-l-3 border-amber-500 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-300 dark:bg-amber-950/60 dark:text-amber-100">
          <Weight className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>
            Load weight raised this from {RISK_LABEL[cp.base_risk]} to {RISK_LABEL[cp.final_risk]}. {cp.override_reason}
          </span>
        </p>
      )}
    </div>
  )
}
