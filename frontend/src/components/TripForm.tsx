import { Loader2, Route } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { fieldLabel } from '@/lib/utils'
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
    <form className="flex flex-col gap-4" onSubmit={submit} aria-busy={loading}>
      {/* Pickup / drop-off style box: hollow circle for origin, solid square for destination. */}
      <div className="relative rounded-xl border bg-input/30 py-1 pr-3 pl-11">
        <span className="pointer-events-none absolute top-[1.375rem] left-4 size-3 rounded-full border-2 border-foreground" aria-hidden="true" />
        <span className="pointer-events-none absolute top-[2.25rem] bottom-[2.25rem] left-[1.3rem] w-px bg-foreground/40" aria-hidden="true" />
        <span className="pointer-events-none absolute bottom-[1.375rem] left-4 size-3 bg-foreground" aria-hidden="true" />
        <PlaceInput bare label="Origin" placeholder="Origin city or address" value={origin} onChange={setOrigin} />
        <div className="h-px bg-border" aria-hidden="true" />
        <PlaceInput bare label="Destination" placeholder="Destination city or address" value={destination} onChange={setDestination} />
      </div>

      <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-[1.3fr_1fr]">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="departure" className={fieldLabel}>
            Departure
          </Label>
          <Input
            id="departure"
            type="datetime-local"
            value={departure}
            required
            // Focus on the native calendar button only matches :focus-within on the input.
            className="h-11 rounded-xl dark:[color-scheme:dark] focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50"
            onChange={(e) => setDeparture(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="load" className={fieldLabel}>
            Load weight (lb)
          </Label>
          <Input
            id="load"
            type="number"
            inputMode="numeric"
            min={0}
            max={200000}
            step={500}
            value={load}
            required
            className="h-11 rounded-xl font-mono"
            onChange={(e) => setLoad(e.target.value)}
          />
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <span id="interval-label" className={fieldLabel}>
          Check weather every
        </span>
        <ToggleGroup
          type="single"
          spacing={0}
          aria-labelledby="interval-label"
          className="w-full divide-x divide-border overflow-hidden rounded-xl border"
          value={String(interval)}
          // Radix lets a single group be cleared; an interval is always required, so ignore that.
          onValueChange={(v) => v && setIntervalMiles(Number(v) as TripInput['interval_miles'])}
        >
          {INTERVALS.map((miles) => (
            <ToggleGroupItem
              key={miles}
              value={String(miles)}
              className="h-11 flex-1 font-mono data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
            >
              {miles} mi
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      <Button type="submit" size="lg" className="h-12 rounded-xl text-[0.95rem] font-semibold shadow-lg shadow-primary/25" disabled={loading}>
        {loading ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Route aria-hidden="true" />}
        {loading ? 'Checking routes and weather…' : 'Compare routes'}
      </Button>
    </form>
  )
}
