import { useEffect, useId, useRef, useState } from 'react'
import { searchPlaces } from '../api'
import type { Place, PlaceQuery } from '../types'

interface Props {
  label: string
  value: PlaceQuery
  onChange: (value: PlaceQuery) => void
  placeholder: string
}

const DEBOUNCE_MS = 250

export function PlaceInput({ label, value, onChange, placeholder }: Props) {
  const id = useId()
  const listId = `${id}-list`
  const [results, setResults] = useState<Place[]>([])
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [searching, setSearching] = useState(false)
  const picked = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const query = value.label
  const resolved = value.lat !== undefined

  useEffect(() => {
    // A picked suggestion already has coordinates; do not search again for its label.
    if (picked.current || query.trim().length < 3) {
      picked.current = false
      setResults([])
      return
    }
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      setSearching(true)
      try {
        const places = await searchPlaces(query.trim(), controller.signal)
        setResults(places)
        setActive(-1)
        // Results can land after the driver has moved on; only open the list for the focused field.
        setOpen(document.activeElement === inputRef.current)
      } catch {
        // Suggestions are optional; the backend geocodes free text on submit.
        setResults([])
      } finally {
        setSearching(false)
      }
    }, DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [query])

  function choose(place: Place) {
    picked.current = true
    onChange(place)
    setOpen(false)
    setResults([])
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!open || results.length === 0) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((i) => (i + 1) % results.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => (i <= 0 ? results.length - 1 : i - 1))
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault()
      choose(results[active])
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  const expanded = open && results.length > 0

  return (
    <div className="field place-field">
      <label htmlFor={id}>{label}</label>
      <div className="place-input">
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={listId}
          aria-activedescendant={expanded && active >= 0 ? `${listId}-${active}` : undefined}
          placeholder={placeholder}
          value={query}
          required
          onChange={(e) => onChange({ label: e.target.value })}
          onKeyDown={onKeyDown}
          onFocus={() => results.length && setOpen(true)}
          onBlur={() => setOpen(false)}
        />
        <span className="place-status" aria-hidden="true">
          {searching ? 'searching' : resolved ? 'located' : ''}
        </span>
      </div>
      <ul id={listId} role="listbox" className="suggestions" hidden={!expanded}>
        {results.map((place, i) => (
          <li
            key={`${place.lat},${place.lng},${i}`}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === active}
            // mousedown fires before the input's blur, so the click is not lost
            onMouseDown={(e) => {
              e.preventDefault()
              choose(place)
            }}
          >
            {place.label}
          </li>
        ))}
      </ul>
    </div>
  )
}
