/**
 * LLM usage reports (backend Phase 1.4.8). Counts and labels only: the backend never sends prompts,
 * replies, ids that lead to conversations, or credentials.
 *
 * `null` means unknown (nothing reported, or no verified price), never zero. Estimated tokens are an
 * upper bound for calls the provider reported nothing for, and are never part of `total`.
 */

export type UsageStatus = 'succeeded' | 'failed' | 'cancelled' | 'unknown_outcome' | 'in_progress'

export interface RequestCounts {
  total: number
  succeeded: number
  failed: number
  cancelled: number
  unknownOutcome: number
  inProgress: number
}

export interface TokenTotals {
  input: number | null
  output: number | null
  reasoning: number | null
  total: number | null
  estimated: number | null
  rowsWithReportedUsage: number
  rowsEstimatedOnly: number
}

export interface CostTotals {
  /** Decimal string; null while no verified price covers any call. */
  known: string | null
  currency: string
  unknownCostRequests: number
  estimatedBasisRequests: number
}

export interface UsageTotals {
  requests: RequestCounts
  tokens: TokenTotals
  /** Administrator reports only. */
  cost?: CostTotals
}

export interface DayRange {
  startDate: string
  endDate: string
}

export interface DayPoint {
  date: string
  totals: UsageTotals
}

export interface MonthPoint {
  month: string
  totals: UsageTotals
}

export interface RequestItem {
  createdAt: string
  provider: string
  model: string
  status: UsageStatus
  tokens: { input: number | null; output: number | null; reasoning: number | null; total: number | null; estimated: number | null }
  durationMs: number | null
  errorCategory: string | null
  /** Administrator view of one user only. */
  errorKind?: string | null
  cost?: { amount: string; currency: string; basis: string } | null
}

export interface Page<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
}

export interface MyUsageSummary {
  timezone: string
  range: DayRange
  totals: UsageTotals
  today: UsageTotals
  thisMonth: UsageTotals
}

export interface Series<T> {
  timezone: string
  points: T[]
}

export interface ModelUsage {
  provider: string
  model: string
  totals: UsageTotals
}

export interface AdminUsageSummary {
  timezone: string
  range: DayRange
  totals: UsageTotals
  activeUsers: number
  latencyMs: { avg: number | null; p95: number | null }
  byModel: ModelUsage[]
}

export interface UserRef {
  id: string
  firstName: string
  lastName: string
  email: string
  isActive: boolean
}

export interface UserUsageRow {
  /** null: usage of users who no longer exist, grouped together. */
  user: UserRef | null
  totals: UsageTotals
  lastActivityAt: string
}

export interface AdminUserUsage {
  timezone: string
  range: DayRange
  user: UserRef
  summary: UsageTotals
  days: DayPoint[]
  requests: Page<RequestItem>
}

export interface ProviderState {
  blockedNow: boolean
  blockedUntil: string | null
  consecutiveFailures: number
  remainingRequests: number | null
  resetRequestsAt: string | null
  remainingTokens: number | null
  resetTokensAt: string | null
  observedAt: string | null
}

export interface ProviderUsage {
  provider: string
  model: string
  requests: number
  failed: number
  failureRate: number | null
  failuresByCategory: Record<string, number>
  state: ProviderState | null
}

export type Purpose = 'conversation_answer' | 'evaluation' | 'smoke_test' | 'all'
export type UserSort = 'requests' | 'tokens' | 'failed' | 'cost' | 'last_activity'

export interface RangeParams {
  startDate?: string
  endDate?: string
}

export interface AdminFilters extends RangeParams {
  purpose?: Purpose
}
