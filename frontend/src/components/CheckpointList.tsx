import { Weight } from 'lucide-react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn, fieldLabel } from '@/lib/utils'
import { RISK_LABEL, formatClock, formatTime } from '../risk'
import type { RouteResult } from '../types'
import { RiskBadge } from './RiskBadge'

interface Props {
  route: RouteResult
  selectedIndex: number | null
  onSelect: (index: number) => void
}

export function CheckpointList({ route, selectedIndex, onSelect }: Props) {
  return (
    <section className="flex flex-col gap-2" aria-labelledby="checkpoints-heading">
      <h2 id="checkpoints-heading" className={fieldLabel}>
        Route {route.id} checkpoints <span className="font-normal normal-case">({route.checkpoints.length})</span>
      </h2>
      {/* Compact cells so all six columns fit the panel; the Table wrapper still scrolls as a fallback. */}
      <Table className="text-[0.8rem] [&_td]:px-1.5 [&_td]:py-1 [&_th]:h-9 [&_th]:px-1.5">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead>Mile</TableHead>
            <TableHead>ETA</TableHead>
            <TableHead>Wind</TableHead>
            <TableHead>Rain</TableHead>
            <TableHead>Snow</TableHead>
            <TableHead>Risk</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="font-mono">
          {route.checkpoints.map((cp) => {
            const selected = cp.index === selectedIndex
            const clock = formatClock(cp.eta)
            return (
              <TableRow
                key={cp.index}
                tabIndex={0}
                aria-current={selected ? 'true' : undefined}
                aria-label={`Mile ${Math.round(cp.mile)}, ETA ${formatTime(cp.eta)}, ${RISK_LABEL[cp.final_risk]} risk${cp.load_override ? ', raised by load weight' : ''}`}
                className={cn(
                  'h-11 cursor-pointer focus-visible:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                  selected && 'bg-primary/15 hover:bg-primary/20',
                )}
                onClick={() => onSelect(cp.index)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onSelect(cp.index)
                  }
                }}
              >
                <TableCell>{Math.round(cp.mile)}</TableCell>
                <TableCell className="leading-tight whitespace-nowrap">
                  {clock.time}
                  <span className="block text-[0.7rem] text-muted-foreground">{clock.day}</span>
                </TableCell>
                <TableCell>{cp.wind_mph.toFixed(0)}</TableCell>
                <TableCell>{cp.rain_in_hr.toFixed(2)}</TableCell>
                <TableCell>{cp.snow_in_hr.toFixed(2)}</TableCell>
                <TableCell className="font-sans">
                  <span className="flex items-center gap-1 whitespace-nowrap">
                    <RiskBadge risk={cp.final_risk} />
                    {cp.load_override && (
                      <Weight className="size-3.5 shrink-0 text-amber-700 dark:text-amber-200" aria-label={cp.override_reason ?? 'Raised by load weight'} />
                    )}
                  </span>
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
      <p className="text-xs text-muted-foreground">Wind in mph, rain and snow in inches per hour, at the truck's ETA.</p>
    </section>
  )
}
