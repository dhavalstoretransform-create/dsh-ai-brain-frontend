/**
 * The usage report API (`/api/v1/usage/me/*` and `/api/v1/admin/usage/*`, backend Phase 1.4.8).
 *
 * `/usage/me` is always the signed-in user's own usage: the backend takes no user id there. The
 * administrator reports need `usage.read` (and `users.read` for the per-user ones); the backend checks
 * every request. Responses are kept in memory only and never logged.
 */
import { apiClient } from '@/services/api-client'
import type {
  AdminFilters,
  AdminUsageSummary,
  AdminUserUsage,
  CostTotals,
  DayPoint,
  DayRange,
  MonthPoint,
  MyUsageSummary,
  Page,
  ProviderUsage,
  RangeParams,
  RequestItem,
  Series,
  UsageStatus,
  UsageTotals,
  UserRef,
  UserSort,
  UserUsageRow,
} from './types'

export const MAX_PAGE_SIZE = 100
export const DEFAULT_PAGE_SIZE = 20

// --- Wire shapes (snake_case, as the backend sends them) ---------------------------------------

interface TotalsWire {
  requests: {
    total: number
    succeeded: number
    failed: number
    cancelled: number
    unknown_outcome: number
    in_progress: number
  }
  tokens: {
    input: number | null
    output: number | null
    reasoning: number | null
    total: number | null
    estimated: number | null
    rows_with_reported_usage: number
    rows_estimated_only: number
  }
  cost?: { known: string | null; currency: string; unknown_cost_requests: number; estimated_basis_requests: number }
}

interface RangeWire {
  start_date: string
  end_date: string
}

interface RequestWire {
  created_at: string
  provider: string
  model: string
  status: UsageStatus
  tokens: RequestItem['tokens']
  duration_ms: number | null
  error_category: string | null
  error_kind?: string | null
  cost?: { amount: string; currency: string; basis: string } | null
}

interface UserWire {
  id: string
  first_name: string
  last_name: string
  email: string
  is_active: boolean
}

interface ProviderWire {
  provider: string
  model: string
  requests: number
  failed: number
  failure_rate: number | null
  failures_by_category: Record<string, number>
  state: {
    blocked_now: boolean
    blocked_until: string | null
    consecutive_failures: number
    remaining_requests: number | null
    reset_requests_at: string | null
    remaining_tokens: number | null
    reset_tokens_at: string | null
    observed_at: string | null
  } | null
}

// --- Mapping -------------------------------------------------------------------------------------

function toCost(wire: NonNullable<TotalsWire['cost']>): CostTotals {
  return {
    known: wire.known,
    currency: wire.currency,
    unknownCostRequests: wire.unknown_cost_requests,
    estimatedBasisRequests: wire.estimated_basis_requests,
  }
}

export function toTotals(wire: TotalsWire): UsageTotals {
  const { requests: r, tokens: t } = wire
  return {
    requests: {
      total: r.total,
      succeeded: r.succeeded,
      failed: r.failed,
      cancelled: r.cancelled,
      unknownOutcome: r.unknown_outcome,
      inProgress: r.in_progress,
    },
    tokens: {
      input: t.input,
      output: t.output,
      reasoning: t.reasoning,
      total: t.total,
      estimated: t.estimated,
      rowsWithReportedUsage: t.rows_with_reported_usage,
      rowsEstimatedOnly: t.rows_estimated_only,
    },
    ...(wire.cost ? { cost: toCost(wire.cost) } : {}),
  }
}

const toRange = (wire: RangeWire): DayRange => ({ startDate: wire.start_date, endDate: wire.end_date })

function toRequest(wire: RequestWire): RequestItem {
  return {
    createdAt: wire.created_at,
    provider: wire.provider,
    model: wire.model,
    status: wire.status,
    tokens: wire.tokens,
    durationMs: wire.duration_ms,
    errorCategory: wire.error_category,
    ...('error_kind' in wire ? { errorKind: wire.error_kind ?? null } : {}),
    ...('cost' in wire ? { cost: wire.cost ?? null } : {}),
  }
}

const toUser = (wire: UserWire): UserRef => ({
  id: wire.id,
  firstName: wire.first_name,
  lastName: wire.last_name,
  email: wire.email,
  isActive: wire.is_active,
})

const toDay = (wire: { date: string; totals: TotalsWire }): DayPoint => ({ date: wire.date, totals: toTotals(wire.totals) })
const toMonth = (wire: { month: string; totals: TotalsWire }): MonthPoint => ({
  month: wire.month,
  totals: toTotals(wire.totals),
})

function rangeParams(range: RangeParams): Record<string, string> {
  return {
    ...(range.startDate ? { start_date: range.startDate } : {}),
    ...(range.endDate ? { end_date: range.endDate } : {}),
  }
}

function adminParams(filters: AdminFilters): Record<string, string> {
  return { ...rangeParams(filters), ...(filters.purpose ? { purpose: filters.purpose } : {}) }
}

// --- The signed-in user's own usage --------------------------------------------------------------

export async function getMySummary(range: RangeParams, signal?: AbortSignal): Promise<MyUsageSummary> {
  const { data } = await apiClient.get<{
    timezone: string
    range: RangeWire
    totals: TotalsWire
    today: TotalsWire
    this_month: TotalsWire
  }>('/usage/me/summary', { params: rangeParams(range), signal })
  return {
    timezone: data.timezone,
    range: toRange(data.range),
    totals: toTotals(data.totals),
    today: toTotals(data.today),
    thisMonth: toTotals(data.this_month),
  }
}

export async function getMyDaily(range: RangeParams, signal?: AbortSignal): Promise<Series<DayPoint>> {
  const { data } = await apiClient.get<{ timezone: string; days: { date: string; totals: TotalsWire }[] }>(
    '/usage/me/daily',
    { params: rangeParams(range), signal },
  )
  return { timezone: data.timezone, points: data.days.map(toDay) }
}

export async function getMyMonthly(signal?: AbortSignal): Promise<Series<MonthPoint>> {
  const { data } = await apiClient.get<{ timezone: string; months: { month: string; totals: TotalsWire }[] }>(
    '/usage/me/monthly',
    { signal },
  )
  return { timezone: data.timezone, points: data.months.map(toMonth) }
}

export async function getMyRequests(
  options: RangeParams & { page?: number; pageSize?: number },
  signal?: AbortSignal,
): Promise<Page<RequestItem>> {
  const { data } = await apiClient.get<{ items: RequestWire[]; total: number; page: number; page_size: number }>(
    '/usage/me/requests',
    { params: { ...rangeParams(options), page: options.page ?? 1, page_size: options.pageSize ?? DEFAULT_PAGE_SIZE }, signal },
  )
  return { items: data.items.map(toRequest), total: data.total, page: data.page, pageSize: data.page_size }
}

// --- Everyone's usage (usage.read) ---------------------------------------------------------------

export async function getAdminSummary(filters: AdminFilters, signal?: AbortSignal): Promise<AdminUsageSummary> {
  const { data } = await apiClient.get<{
    timezone: string
    range: RangeWire
    totals: TotalsWire
    active_users: number
    latency_ms: { avg: number | null; p95: number | null }
    by_model: { provider: string; model: string; totals: TotalsWire }[]
  }>('/admin/usage/summary', { params: adminParams(filters), signal })
  return {
    timezone: data.timezone,
    range: toRange(data.range),
    totals: toTotals(data.totals),
    activeUsers: data.active_users,
    latencyMs: data.latency_ms,
    byModel: data.by_model.map((m) => ({ provider: m.provider, model: m.model, totals: toTotals(m.totals) })),
  }
}

export async function getAdminDaily(filters: AdminFilters, signal?: AbortSignal): Promise<Series<DayPoint>> {
  const { data } = await apiClient.get<{ timezone: string; days: { date: string; totals: TotalsWire }[] }>(
    '/admin/usage/daily',
    { params: adminParams(filters), signal },
  )
  return { timezone: data.timezone, points: data.days.map(toDay) }
}

export async function getAdminMonthly(
  filters: Pick<AdminFilters, 'purpose'>,
  signal?: AbortSignal,
): Promise<Series<MonthPoint>> {
  const { data } = await apiClient.get<{ timezone: string; months: { month: string; totals: TotalsWire }[] }>(
    '/admin/usage/monthly',
    { params: filters.purpose ? { purpose: filters.purpose } : {}, signal },
  )
  return { timezone: data.timezone, points: data.months.map(toMonth) }
}

export async function getUsageByUser(
  options: AdminFilters & { search?: string; sort?: UserSort; order?: 'asc' | 'desc'; page?: number; pageSize?: number },
  signal?: AbortSignal,
): Promise<Page<UserUsageRow>> {
  const { data } = await apiClient.get<{
    items: { user: UserWire | null; totals: TotalsWire; last_activity_at: string }[]
    total: number
    page: number
    page_size: number
  }>('/admin/usage/users', {
    params: {
      ...adminParams(options),
      ...(options.search ? { search: options.search } : {}),
      sort: options.sort ?? 'requests',
      order: options.order ?? 'desc',
      page: options.page ?? 1,
      page_size: options.pageSize ?? DEFAULT_PAGE_SIZE,
    },
    signal,
  })
  return {
    items: data.items.map((row) => ({
      user: row.user ? toUser(row.user) : null,
      totals: toTotals(row.totals),
      lastActivityAt: row.last_activity_at,
    })),
    total: data.total,
    page: data.page,
    pageSize: data.page_size,
  }
}

export async function getUserUsage(
  userId: string,
  options: AdminFilters & { page?: number; pageSize?: number },
  signal?: AbortSignal,
): Promise<AdminUserUsage> {
  const { data } = await apiClient.get<{
    timezone: string
    range: RangeWire
    user: UserWire
    summary: TotalsWire
    days: { date: string; totals: TotalsWire }[]
    requests: { items: RequestWire[]; total: number; page: number; page_size: number }
  }>(`/admin/usage/users/${encodeURIComponent(userId)}`, {
    params: { ...adminParams(options), page: options.page ?? 1, page_size: options.pageSize ?? DEFAULT_PAGE_SIZE },
    signal,
  })
  return {
    timezone: data.timezone,
    range: toRange(data.range),
    user: toUser(data.user),
    summary: toTotals(data.summary),
    days: data.days.map(toDay),
    requests: {
      items: data.requests.items.map(toRequest),
      total: data.requests.total,
      page: data.requests.page,
      pageSize: data.requests.page_size,
    },
  }
}

export async function getProviderUsage(range: RangeParams, signal?: AbortSignal): Promise<ProviderUsage[]> {
  const { data } = await apiClient.get<{ providers: ProviderWire[] }>('/admin/usage/providers', {
    params: rangeParams(range),
    signal,
  })
  return data.providers.map((p) => ({
    provider: p.provider,
    model: p.model,
    requests: p.requests,
    failed: p.failed,
    failureRate: p.failure_rate,
    failuresByCategory: p.failures_by_category,
    state: p.state && {
      blockedNow: p.state.blocked_now,
      blockedUntil: p.state.blocked_until,
      consecutiveFailures: p.state.consecutive_failures,
      remainingRequests: p.state.remaining_requests,
      resetRequestsAt: p.state.reset_requests_at,
      remainingTokens: p.state.remaining_tokens,
      resetTokensAt: p.state.reset_tokens_at,
      observedAt: p.state.observed_at,
    },
  }))
}
