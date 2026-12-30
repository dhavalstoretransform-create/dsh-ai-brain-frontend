import { Button } from './Button'

interface PaginationProps {
  page: number
  pageSize: number
  total: number
  /** What is being paged, for the accessible name, e.g. "users". */
  noun: string
  onChange: (page: number) => void
  disabled?: boolean
}

/** "Showing 21–40 of 95" with previous and next buttons. Pages count from 1. */
export function Pagination({ page, pageSize, total, noun, onChange, disabled = false }: PaginationProps) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const first = total === 0 ? 0 : Math.min(total, (page - 1) * pageSize + 1)
  const last = Math.min(total, page * pageSize)
  return (
    <nav aria-label={`Pages of ${noun}`} className="flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600">
      <p>
        {total === 0 ? `No ${noun}` : `Showing ${first}–${last} of ${total}`}
      </p>
      <div className="flex items-center gap-2">
        <Button variant="secondary" onClick={() => onChange(page - 1)} disabled={disabled || page <= 1}>
          Previous
        </Button>
        <span>
          Page {Math.min(page, pages)} of {pages}
        </span>
        <Button variant="secondary" onClick={() => onChange(page + 1)} disabled={disabled || page >= pages}>
          Next
        </Button>
      </div>
    </nav>
  )
}
