import { useEffect, useRef, useState } from 'react'
import { RISK_COLOR, RISK_LABEL, RISK_ORDER } from '../risk'

interface Props {
  start: string
  maxHour: number
  hour: number
  onChange: (hour: number) => void
}

const HOURS_PER_SECOND = 4 // 48 h plays in 12 s

const readout = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

export function ForecastTimeline({ start, maxHour, hour, onChange }: Props) {
  const [playing, setPlaying] = useState(false)
  const hourRef = useRef(hour)
  useEffect(() => {
    hourRef.current = hour
  }, [hour])

  useEffect(() => {
    if (!playing) return
    let frame = 0
    let last = performance.now()
    const tick = (now: number) => {
      const next = hourRef.current + ((now - last) / 1000) * HOURS_PER_SECOND
      last = now
      if (next >= maxHour) {
        onChange(maxHour)
        setPlaying(false)
        return
      }
      onChange(next)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, maxHour, onChange])

  function togglePlay() {
    if (!playing && hour >= maxHour) onChange(0)
    setPlaying((p) => !p)
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    // The slider moves in fine steps for smooth dragging; arrow keys jump whole hours.
    const delta = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 6, PageDown: -6 }[e.key]
    if (delta === undefined) return
    e.preventDefault()
    setPlaying(false)
    onChange(Math.min(maxHour, Math.max(0, Math.round(hour) + delta)))
  }

  const moment = new Date(Date.parse(start) + hour * 3_600_000)
  moment.setMinutes(Math.round(moment.getMinutes() / 15) * 15, 0, 0)

  return (
    <div className="timeline" role="group" aria-label="Forecast timeline">
      <button
        type="button"
        className="play"
        onClick={togglePlay}
        aria-label={playing ? 'Pause forecast playback' : 'Play forecast'}
      >
        {playing ? (
          <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="2" width="3.5" height="12" /><rect x="9.5" y="2" width="3.5" height="12" /></svg>
        ) : (
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2l10 6-10 6z" /></svg>
        )}
      </button>
      <div className="timeline-track">
        <div className="timeline-readout">
          <output htmlFor="forecast-hour">{readout.format(moment)}</output>
          <span className="muted">+{Math.floor(hour)} h after departure</span>
        </div>
        <input
          id="forecast-hour"
          type="range"
          min={0}
          max={maxHour}
          step={0.05}
          value={hour}
          aria-label="Forecast hour after departure"
          aria-valuetext={`${Math.floor(hour)} hours after departure, ${readout.format(moment)}`}
          onChange={(e) => {
            setPlaying(false)
            onChange(Number(e.target.value))
          }}
          onKeyDown={onKeyDown}
        />
        <div className="timeline-ticks" aria-hidden="true">
          {[0, 12, 24, 36, 48].map((h) => <span key={h}>{h} h</span>)}
        </div>
      </div>
      <ul className="legend" aria-label="Risk colours">
        {RISK_ORDER.map((key) => (
          <li key={key}>
            <i style={{ background: RISK_COLOR[key] }} aria-hidden="true" />
            {RISK_LABEL[key]}
          </li>
        ))}
        <li><i className="legend-override" aria-hidden="true" />Raised by load weight</li>
        <li><i className="legend-truck" aria-hidden="true" />Truck at this hour</li>
      </ul>
    </div>
  )
}
