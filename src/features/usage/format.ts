/**
 * Wording for usage figures. Unknown values read "Unknown", never 0; estimates are labelled as such.
 * Day and month buckets are dates in the backend's reporting time zone, shown as they are (no
 * conversion); request times are instants, shown in the browser's local time.
 */
import type { UsageStatus } from './types'

const counter = new Intl.NumberFormat('en-US')

export const UNKNOWN = 'Unknown'

export function formatCount(value: number): string {
  return counter.format(value)
}

export function formatTokens(value: number | null): string {
  return value === null ? UNKNOWN : counter.format(value)
}

/** "≈ 2,560 estimated", or null when there is no estimate. */
export function estimatedText(value: number | null): string | null {
  return value === null ? null : `≈ ${counter.format(value)} estimated`
}

export function formatCost(amount: string | null, currency: string): string {
  if (amount === null) return UNKNOWN
  const value = Number(amount)
  if (!Number.isFinite(value)) return UNKNOWN
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: value !== 0 && Math.abs(value) < 0.01 ? 8 : 2,
  }).format(value)
}

export function formatDuration(ms: number | null): string {
  if (ms === null) return UNKNOWN
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`
}

export function formatInstant(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return UNKNOWN
  return date.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })
}

/** "Dec 29" for "2026-12-29", without moving it into another time zone. */
export function dayLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  if (!y || !m || !d) return isoDate
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
}

/** "Dec 2026" for "2026-12". */
export function monthLabel(isoMonth: string): string {
  const [y, m] = isoMonth.split('-').map(Number)
  if (!y || !m) return isoMonth
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })
}

export const STATUS_TEXT: Record<UsageStatus, string> = {
  succeeded: 'Succeeded',
  failed: 'Failed',
  cancelled: 'Cancelled',
  unknown_outcome: 'Outcome unknown',
  in_progress: 'In progress',
}

const CATEGORY_TEXT: Record<string, string> = {
  provider_busy: 'Assistant busy',
  timeout: 'Took too long',
  provider_error: 'Provider error',
  service_configuration: 'Service problem',
  unusable_reply: 'Unusable reply',
  cancelled: 'Cancelled',
  unknown_outcome: 'Outcome unknown',
  other: 'Other problem',
}

export function categoryText(category: string | null): string | null {
  if (category === null) return null
  return CATEGORY_TEXT[category] ?? 'Other problem'
}

/** The date `days` days before `from` (a "YYYY-MM-DD" string), in the same calendar. */
export function shiftDate(from: string, days: number): string {
  const [y, m, d] = from.split('-').map(Number)
  const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1))
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/** Today's date in UTC, the backend's initial reporting time zone. */
export function todayUtc(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10)
}
