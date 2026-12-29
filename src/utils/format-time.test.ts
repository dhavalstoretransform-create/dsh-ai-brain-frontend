import { describe, expect, it } from 'vitest'
import { formatDate, formatDateTime, formatRelativeTime } from './format-time'

const NOW = Date.parse('2026-12-28T12:00:00Z')

describe('formatRelativeTime', () => {
  it('describes recent and older times', () => {
    expect(formatRelativeTime('2026-12-28T11:59:40Z', NOW)).toBe('just now')
    expect(formatRelativeTime('2026-12-28T11:55:00Z', NOW)).toBe('5 minutes ago')
    expect(formatRelativeTime('2026-12-28T09:00:00Z', NOW)).toBe('3 hours ago')
    expect(formatRelativeTime('2026-12-27T12:00:00Z', NOW)).toBe('yesterday')
    expect(formatRelativeTime('2026-12-14T12:00:00Z', NOW)).toBe('2 weeks ago')
    expect(formatRelativeTime('2025-12-28T12:00:00Z', NOW)).toBe('last year')
    expect(formatRelativeTime('2027-01-27T12:00:00Z', NOW)).toBe('in 4 weeks')
    expect(formatRelativeTime('2027-02-28T12:00:00Z', NOW)).toBe('in 2 months')
  })

  it('returns an empty string for invalid input', () => {
    expect(formatRelativeTime('not a date', NOW)).toBe('')
    expect(formatDateTime('not a date')).toBe('')
    expect(formatDate('')).toBe('')
  })

  it('formats absolute dates', () => {
    expect(formatDate('2026-12-28T12:00:00Z')).toMatch(/2026/)
    expect(formatDateTime('2026-12-28T12:00:00Z')).toMatch(/2026/)
  })
})
