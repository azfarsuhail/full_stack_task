import { Gauge, Pause, Play } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { usePlayback } from '@/hooks/usePlayback'
import { RISK_COLOR, RISK_LABEL, RISK_ORDER } from '../risk'

interface Props {
  start: string
  maxHour: number
  hour: number
  onChange: (hour: number) => void
}

const DEFAULT_SPEED = 4 // forecast hours per second: 48 h plays in 12 s
const KEY_STEPS: Record<string, number> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 6, PageDown: -6 }

const readout = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

export function ForecastTimeline({ start, maxHour, hour, onChange }: Props) {
  const [speed, setSpeed] = useState(DEFAULT_SPEED)
  const playback = usePlayback(hour, maxHour, onChange, speed)

  function onHourKeyDown(e: React.KeyboardEvent) {
    // The slider moves in fine steps for smooth dragging; arrow keys jump whole hours.
    // preventDefault also stops Radix's own 0.05 h keyboard step.
    const delta = KEY_STEPS[e.key]
    if (delta === undefined) return
    e.preventDefault()
    playback.pause()
    onChange(Math.min(maxHour, Math.max(0, Math.round(hour) + delta)))
  }

  const moment = new Date(Date.parse(start) + hour * 3_600_000)
  moment.setMinutes(Math.round(moment.getMinutes() / 15) * 15, 0, 0)

  return (
    <div
      role="group"
      aria-label="Forecast timeline"
      className="absolute inset-x-3 bottom-7 z-10 grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 rounded-lg border bg-card/95 p-3 shadow-xl backdrop-blur-sm min-[1100px]:grid-cols-[auto_1fr_11rem] max-[900px]:static max-[900px]:m-2"
    >
      <Button
        size="icon"
        className="size-11"
        onClick={playback.toggle}
        aria-label={playback.playing ? 'Pause forecast playback' : 'Play forecast'}
      >
        {playback.playing ? <Pause className="fill-current" /> : <Play className="fill-current" />}
      </Button>

      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-baseline gap-x-2.5 text-sm">
          <output htmlFor="forecast-hour" className="font-mono font-medium">
            {readout.format(moment)}
          </output>
          <span className="text-xs text-muted-foreground">+{Math.floor(hour)} h after departure</span>
        </div>
        <Slider
          min={0}
          max={maxHour}
          step={0.05}
          value={[hour]}
          className="h-11"
          onValueChange={([value]) => {
            playback.pause()
            onChange(value)
          }}
          onKeyDown={onHourKeyDown}
          thumbProps={{
            id: 'forecast-hour',
            'aria-label': 'Forecast hour after departure',
            'aria-valuetext': `${Math.floor(hour)} hours after departure, ${readout.format(moment)}`,
          }}
        />
        <div className="-mt-2 flex justify-between font-mono text-[0.7rem] text-muted-foreground" aria-hidden="true">
          {[0, 12, 24, 36, 48].map((h) => (
            <span key={h}>{h} h</span>
          ))}
        </div>
      </div>

      <div className="col-span-full flex items-center gap-3 min-[1100px]:col-span-1 min-[1100px]:flex-col min-[1100px]:items-stretch min-[1100px]:gap-0">
        <span id="speed-label" className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
          <Gauge className="size-3.5" aria-hidden="true" />
          Speed <span className="font-mono text-foreground">{speed} h/s</span>
        </span>
        <Slider
          min={1}
          max={12}
          step={1}
          value={[speed]}
          className="h-11"
          onValueChange={([value]) => setSpeed(value)}
          thumbProps={{
            'aria-labelledby': 'speed-label',
            'aria-valuetext': `${speed} forecast hours per second`,
          }}
        />
      </div>

      <ul className="col-span-full flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-muted-foreground" aria-label="Map legend">
        {RISK_ORDER.map((key) => (
          <li key={key} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-[2px]" style={{ background: RISK_COLOR[key] }} aria-hidden="true" />
            {RISK_LABEL[key]}
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full border-2 border-white" aria-hidden="true" />
          Raised by load weight
        </li>
        <li className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full bg-white outline-1 outline-offset-1 outline-white" aria-hidden="true" />
          Truck at this hour
        </li>
      </ul>
    </div>
  )
}
