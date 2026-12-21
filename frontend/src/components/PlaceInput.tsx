import { Loader2, MapPin } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn, fieldLabel } from '@/lib/utils'
import { searchPlaces } from '../api'
import type { Place, PlaceQuery } from '../types'

interface Props {
  label: string
  value: PlaceQuery
  onChange: (value: PlaceQuery) => void
  placeholder: string
  /** Borderless input with a screen-reader-only label, for use inside a shared container. */
  bare?: boolean
}

const DEBOUNCE_MS = 250

export function PlaceInput({ label, value, onChange, placeholder, bare = false }: Props) {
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
    } else if (e.key === 'Enter' && active >= 0 && !e.nativeEvent.isComposing) {
      e.preventDefault()
      choose(results[active])
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  const expanded = open && results.length > 0

  return (
    <div className={cn('relative flex flex-col', !bare && 'gap-1.5')}>
      <Label htmlFor={id} className={bare ? 'sr-only' : fieldLabel}>
        {label}
      </Label>
      <div className="relative">
        <Input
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
          className={cn(
            'h-11 pr-24',
            bare && 'rounded-none border-0 bg-transparent px-0 shadow-none focus-visible:ring-0 focus-visible:shadow-[inset_0_-2px_0_var(--color-ring)] dark:bg-transparent',
          )}
          onChange={(e) => onChange({ label: e.target.value })}
          onKeyDown={onKeyDown}
          onFocus={() => results.length && setOpen(true)}
          onBlur={() => setOpen(false)}
        />
        <span
          className="pointer-events-none absolute inset-y-0 right-3 flex items-center gap-1 text-xs text-muted-foreground"
          aria-hidden="true"
        >
          {searching ? (
            <>
              <Loader2 className="size-3.5 animate-spin" /> searching
            </>
          ) : resolved ? (
            <>
              <MapPin className="size-3.5 text-primary" /> located
            </>
          ) : null}
        </span>
      </div>
      <ul
        id={listId}
        role="listbox"
        hidden={!expanded}
        className="absolute top-full right-0 left-0 z-20 mt-1 rounded-md border bg-popover p-1 text-popover-foreground shadow-lg"
      >
        {results.map((place, i) => (
          <li
            key={`${place.lat},${place.lng},${i}`}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === active}
            className="flex min-h-11 cursor-pointer items-center gap-2 rounded-sm px-2.5 text-sm hover:bg-accent aria-selected:bg-accent"
            // mousedown fires before the input's blur, so the click is not lost
            onMouseDown={(e) => {
              e.preventDefault()
              choose(place)
            }}
          >
            <MapPin className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            {place.label}
          </li>
        ))}
      </ul>
    </div>
  )
}
