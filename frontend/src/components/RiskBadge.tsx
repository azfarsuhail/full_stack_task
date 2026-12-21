import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { RISK_COLOR, RISK_LABEL } from '../risk'
import type { RiskKey } from '../types'

// Tier name is always printed, so the badge never relies on colour alone.
export function RiskBadge({ risk, className }: { risk: RiskKey; className?: string }) {
  return (
    <Badge
      className={cn('border-transparent font-semibold', risk === 'no_travel' ? 'text-white' : 'text-zinc-950', className)}
      style={{ background: RISK_COLOR[risk] }}
    >
      {RISK_LABEL[risk]}
    </Badge>
  )
}
