import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@/services/api-client'
import { getMyRequests, getMySummary, getProviderUsage, getUsageByUser, getUserUsage } from './api'

const totalsWire = (total: number, cost?: object) => ({
  requests: { total, succeeded: total, failed: 0, cancelled: 0, unknown_outcome: 0, in_progress: 0 },
  tokens: {
    input: null,
    output: null,
    reasoning: null,
    total: null,
    estimated: 812,
    rows_with_reported_usage: 0,
    rows_estimated_only: 1,
  },
  ...(cost ? { cost } : {}),
})

function respond(data: unknown) {
  return vi.spyOn(apiClient, 'get').mockResolvedValue({ data } as never)
}

afterEach(() => vi.restoreAllMocks())

describe('usage api', () => {
  it('asks for my own usage without any user id and keeps unknown tokens null', async () => {
    const get = respond({
      timezone: 'UTC',
      range: { start_date: '2026-12-01', end_date: '2026-12-29' },
      totals: totalsWire(1),
      today: totalsWire(0),
      this_month: totalsWire(1),
    })
    const summary = await getMySummary({ startDate: '2026-12-01', endDate: '2026-12-29' })
    expect(get).toHaveBeenCalledWith('/usage/me/summary', {
      params: { start_date: '2026-12-01', end_date: '2026-12-29' },
      signal: undefined,
    })
    expect(summary.totals.tokens.total).toBeNull()
    expect(summary.totals.tokens.estimated).toBe(812)
    expect(summary.totals.cost).toBeUndefined()
    expect(summary.thisMonth.requests.total).toBe(1)
  })

  it('pages my request history', async () => {
    const get = respond({
      items: [
        {
          created_at: '2026-12-10T10:00:00Z',
          provider: 'groq',
          model: 'm',
          status: 'failed',
          tokens: { input: null, output: null, reasoning: null, total: null, estimated: 812 },
          duration_ms: null,
          error_category: 'timeout',
        },
      ],
      total: 41,
      page: 3,
      page_size: 20,
    })
    const page = await getMyRequests({ page: 3 })
    expect(get.mock.calls[0]?.[1]).toMatchObject({ params: { page: 3, page_size: 20 } })
    expect(page).toMatchObject({ total: 41, page: 3, pageSize: 20 })
    expect(page.items[0]).toMatchObject({ status: 'failed', errorCategory: 'timeout', durationMs: null })
    expect(page.items[0]).not.toHaveProperty('errorKind')
  })

  it('maps administrator reports, keeping unknown cost null and the deleted-users group', async () => {
    respond({
      items: [
        { user: null, totals: totalsWire(2, { known: null, currency: 'USD', unknown_cost_requests: 2, estimated_basis_requests: 0 }), last_activity_at: '2026-12-10T10:00:00Z' },
      ],
      total: 1,
      page: 1,
      page_size: 20,
    })
    const users = await getUsageByUser({ sort: 'failed' })
    expect(users.items[0]?.user).toBeNull()
    expect(users.items[0]?.totals.cost).toEqual({
      known: null,
      currency: 'USD',
      unknownCostRequests: 2,
      estimatedBasisRequests: 0,
    })
  })

  it('encodes the user id in the path and maps provider state', async () => {
    const get = respond({
      timezone: 'UTC',
      range: { start_date: '2026-12-01', end_date: '2026-12-29' },
      user: { id: 'u/1', first_name: 'Ada', last_name: 'L', email: 'a@example.com', is_active: true },
      summary: totalsWire(0),
      days: [],
      requests: { items: [], total: 0, page: 1, page_size: 20 },
    })
    await getUserUsage('u/1', {})
    expect(get.mock.calls[0]?.[0]).toBe('/admin/usage/users/u%2F1')

    respond({
      providers: [
        {
          provider: 'groq',
          model: 'm',
          requests: 4,
          failed: 2,
          failure_rate: 0.5,
          failures_by_category: { provider_busy: 1 },
          state: {
            blocked_now: true,
            blocked_until: '2026-12-29T12:00:00Z',
            consecutive_failures: 3,
            remaining_requests: 7,
            reset_requests_at: null,
            remaining_tokens: null,
            reset_tokens_at: null,
            observed_at: '2026-12-29T11:55:00Z',
          },
        },
      ],
    })
    const [provider] = await getProviderUsage({})
    expect(provider?.state).toMatchObject({ blockedNow: true, consecutiveFailures: 3, remainingRequests: 7 })
  })
})
