import { useEffect, useRef, useState } from 'react'

/**
 * Advances `hour` toward `maxHour` on every animation frame at `hoursPerSecond`,
 * then stops at the end. Speed is read through a ref so changing it mid-play
 * does not restart the loop.
 */
export function usePlayback(hour: number, maxHour: number, onChange: (hour: number) => void, hoursPerSecond: number) {
  const [playing, setPlaying] = useState(false)
  const hourRef = useRef(hour)
  const speedRef = useRef(hoursPerSecond)
  useEffect(() => {
    hourRef.current = hour
    speedRef.current = hoursPerSecond
  }, [hour, hoursPerSecond])

  useEffect(() => {
    if (!playing) return
    let frame = 0
    let last = performance.now()
    const tick = (now: number) => {
      const next = hourRef.current + ((now - last) / 1000) * speedRef.current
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

  function toggle() {
    if (!playing && hourRef.current >= maxHour) onChange(0) // replay from the start
    setPlaying((p) => !p)
  }

  return { playing, toggle, pause: () => setPlaying(false) }
}
