import { describe, expect, it } from 'vitest'
import { ApiError } from '@/services/api-error'
import { describeUsageError } from './errors'
import {
  categoryText,
  dayLabel,
  estimatedText,
  formatCost,
  formatDuration,
  formatTokens,
  monthLabel,
  shiftDate,
  todayUtc,
} from './format'
import { presetRange } from './series'

describe('usage formatting', () => {
  it('shows unknown values as Unknown, never 0', () => {
    expect(formatTokens(null)).toBe('Unknown')
    expect(formatTokens(0)).toBe('0')
    expect(formatTokens(35200)).toBe('35,200')
    expect(formatCost(null, 'USD')).toBe('Unknown')
    expect(formatDuration(null)).toBe('Unknown')
  })

  it('labels estimates and keeps small costs readable', () => {
    expect(estimatedText(2560)).toBe('≈ 2,560 estimated')
    expect(estimatedText(null)).toBeNull()
    expect(formatCost('0.00001235', 'USD')).toBe('$0.00001235')
    expect(formatCost('12.5', 'USD')).toBe('$12.50')
    expect(formatCost('0', 'USD')).toBe('$0.00')
  })

  it('formats durations, bucket labels and public categories', () => {
    expect(formatDuration(840)).toBe('840 ms')
    expect(formatDuration(1840)).toBe('1.8 s')
    expect(dayLabel('2026-12-01')).toBe('Dec 1')
    expect(monthLabel('2026-12')).toBe('Dec 2026')
    expect(categoryText('service_configuration')).toBe('Service problem')
    expect(categoryText('brand_new')).toBe('Other problem')
    expect(categoryText(null)).toBeNull()
  })

  it('computes preset ranges in UTC calendar days', () => {
    expect(shiftDate('2026-03-01', -1)).toBe('2026-02-28')
    expect(presetRange(30, '2026-12-29')).toEqual({ startDate: '2026-11-30', endDate: '2026-12-29' })
    expect(todayUtc(new Date('2026-12-29T23:30:00-05:00'))).toBe('2026-12-30')
  })
})

describe('describeUsageError', () => {
  const http = (status: number) => new ApiError({ kind: 'http', status, code: 'x', message: 'BACKEND TEXT' })

  it('words each failure in frontend terms and never echoes backend text', () => {
    expect(describeUsageError(http(403))).toMatch(/don't have access/)
    expect(describeUsageError(http(401))).toMatch(/sign in again/)
    expect(describeUsageError(http(404))).toMatch(/not found/)
    expect(describeUsageError(http(422))).toMatch(/date range/)
    expect(describeUsageError(http(503))).toMatch(/temporarily unavailable/)
    for (const status of [400, 401, 403, 404, 422, 429, 500, 503]) {
      expect(describeUsageError(http(status))).not.toContain('BACKEND TEXT')
    }
    expect(describeUsageError(new Error('boom'))).toBe('Something went wrong. Please try again.')
  })
})
