import { useState } from 'react'
import type { PlaceQuery, TripInput } from '../types'
import { PlaceInput } from './PlaceInput'

interface Props {
  loading: boolean
  onSubmit: (input: TripInput) => void
}

const INTERVALS = [10, 25, 50] as const

function nextHourLocal(): string {
  const d = new Date()
  d.setHours(d.getHours() + 1, 0, 0, 0)
  // datetime-local wants local wall time without a zone suffix
  const pad = (n: number) => n.toString().padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`
}

export function TripForm({ loading, onSubmit }: Props) {
  const [origin, setOrigin] = useState<PlaceQuery>({ label: '' })
  const [destination, setDestination] = useState<PlaceQuery>({ label: '' })
  const [departure, setDeparture] = useState(nextHourLocal)
  const [load, setLoad] = useState('38000')
  const [interval, setIntervalMiles] = useState<TripInput['interval_miles']>(25)

  function submit(e: React.FormEvent) {
    e.preventDefault()
    onSubmit({
      origin,
      destination,
      departure: new Date(departure).toISOString(),
      load_lb: Number(load),
      interval_miles: interval,
    })
  }

  return (
    <form className="trip-form" onSubmit={submit}>
      <PlaceInput label="Origin" placeholder="City or address" value={origin} onChange={setOrigin} />
      <PlaceInput label="Destination" placeholder="City or address" value={destination} onChange={setDestination} />

      <div className="field-row">
        <div className="field">
          <label htmlFor="departure">Departure</label>
          <input
            id="departure"
            type="datetime-local"
            value={departure}
            required
            onChange={(e) => setDeparture(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="load">Load weight (lb)</label>
          <input
            id="load"
            type="number"
            inputMode="numeric"
            min={0}
            max={200000}
            step={500}
            value={load}
            required
            onChange={(e) => setLoad(e.target.value)}
          />
        </div>
      </div>

      <fieldset className="field segmented">
        <legend>Check weather every</legend>
        <div className="segments">
          {INTERVALS.map((miles) => (
            <label key={miles} className={interval === miles ? 'is-active' : undefined}>
              <input
                type="radio"
                name="interval"
                value={miles}
                checked={interval === miles}
                onChange={() => setIntervalMiles(miles)}
              />
              {miles} mi
            </label>
          ))}
        </div>
      </fieldset>

      <button className="primary" type="submit" disabled={loading}>
        {loading ? 'Checking routes and weather…' : 'Compare routes'}
      </button>
    </form>
  )
}
