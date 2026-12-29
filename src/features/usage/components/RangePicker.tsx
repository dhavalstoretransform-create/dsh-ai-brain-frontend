import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { presetRange } from '../series'
import type { DayRange } from '../types'

const PRESETS = [7, 30, 90] as const

/** Preset ranges (in days, ending today in UTC) plus custom dates. The backend checks the range too. */
export function RangePicker({ value, onChange }: { value: DayRange; onChange: (range: DayRange) => void }) {
  const [start, setStart] = useState(value.startDate)
  const [end, setEnd] = useState(value.endDate)
  const invalid = !start || !end || start > end

  function choose(range: DayRange) {
    setStart(range.startDate)
    setEnd(range.endDate)
    onChange(range)
  }

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
      <div role="group" aria-label="Preset ranges" className="flex gap-2">
        {PRESETS.map((days) => {
          const range = presetRange(days)
          const active = range.startDate === value.startDate && range.endDate === value.endDate
          return (
            <Button key={days} variant={active ? 'primary' : 'secondary'} aria-pressed={active} onClick={() => choose(range)}>
              {days} days
            </Button>
          )
        })}
      </div>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (!invalid) onChange({ startDate: start, endDate: end })
        }}
      >
        <label className="text-sm text-slate-700">
          From
          <input
            type="date"
            value={start}
            onChange={(e) => setStart(e.target.value)}
            className="ml-2 rounded-md border border-slate-300 px-2 py-1.5 text-sm"
          />
        </label>
        <label className="text-sm text-slate-700">
          To
          <input
            type="date"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
            className="ml-2 rounded-md border border-slate-300 px-2 py-1.5 text-sm"
          />
        </label>
        <Button type="submit" variant="secondary" disabled={invalid}>
          Apply
        </Button>
      </form>
    </div>
  )
}
