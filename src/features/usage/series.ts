/** Helpers shared by the usage screens (kept out of component files). */
import { dayLabel, monthLabel, shiftDate, todayUtc } from './format'
import type { DayPoint, DayRange, MonthPoint } from './types'

export interface BarPoint {
  label: string
  requests: number
  failed: number
}

/** The last `days` days, ending today in UTC (the backend's reporting time zone). */
export function presetRange(days: number, today: string = todayUtc()): DayRange {
  return { startDate: shiftDate(today, -(days - 1)), endDate: today }
}

export const dayBars = (points: DayPoint[]): BarPoint[] =>
  points.map((p) => ({ label: dayLabel(p.date), requests: p.totals.requests.total, failed: p.totals.requests.failed }))

export const monthBars = (points: MonthPoint[]): BarPoint[] =>
  points.map((p) => ({ label: monthLabel(p.month), requests: p.totals.requests.total, failed: p.totals.requests.failed }))

export function zoneNote(timezone: string): string {
  return `Days are in ${timezone}.`
}
