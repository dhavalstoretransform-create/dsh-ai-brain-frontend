import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppLayout } from '@/components/layout/AppLayout'
import { AuthProvider } from '@/features/authentication/AuthProvider'
import { ProtectedRoute } from '@/features/authentication/components/ProtectedRoute'
import { ApiError } from '@/services/api-error'
import { authenticated } from '@/test/auth-fixtures'
import * as api from '../api'
import type { Page, RequestItem, UsageTotals } from '../types'
import { AdminUsagePage } from './AdminUsagePage'
import { AdminUserUsagePage } from './AdminUserUsagePage'
import { MyUsagePage } from './MyUsagePage'

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>()
  return {
    ...actual,
    getMySummary: vi.fn(),
    getMyDaily: vi.fn(),
    getMyMonthly: vi.fn(),
    getMyRequests: vi.fn(),
    getAdminSummary: vi.fn(),
    getAdminDaily: vi.fn(),
    getAdminMonthly: vi.fn(),
    getProviderUsage: vi.fn(),
    getUsageByUser: vi.fn(),
    getUserUsage: vi.fn(),
  }
})

const m = vi.mocked
const SECRET = 'BACKEND SECRET TEXT'

function totals(overrides: Partial<UsageTotals['tokens']> = {}, withCost = false): UsageTotals {
  return {
    requests: { total: 5, succeeded: 3, failed: 1, cancelled: 1, unknownOutcome: 0, inProgress: 0 },
    tokens: {
      input: 300,
      output: 60,
      reasoning: null,
      total: 360,
      estimated: 1624,
      rowsWithReportedUsage: 3,
      rowsEstimatedOnly: 2,
      ...overrides,
    },
    ...(withCost ? { cost: { known: null, currency: 'USD', unknownCostRequests: 5, estimatedBasisRequests: 0 } } : {}),
  }
}

function item(overrides: Partial<RequestItem> = {}): RequestItem {
  return {
    createdAt: '2026-12-10T10:00:00Z',
    provider: 'groq',
    model: 'openai/gpt-oss-120b',
    status: 'succeeded',
    tokens: { input: 100, output: 20, reasoning: null, total: 120, estimated: null },
    durationMs: 900,
    errorCategory: null,
    ...overrides,
  }
}

const page = (items: RequestItem[], total = items.length, current = 1): Page<RequestItem> => ({
  items,
  total,
  page: current,
  pageSize: 20,
})

function renderAt(path: string, permissions: string[]) {
  const router = createMemoryRouter(
    [
      {
        element: <AppLayout />,
        children: [
          { path: 'usage', element: <MyUsagePage /> },
          {
            path: 'admin/usage',
            element: <ProtectedRoute permissions={['usage.read']} />,
            children: [
              { index: true, element: <AdminUsagePage /> },
              {
                path: 'users/:userId',
                element: <ProtectedRoute permissions={['usage.read', 'users.read']} />,
                children: [{ index: true, element: <AdminUserUsagePage /> }],
              },
            ],
          },
        ],
      },
    ],
    { initialEntries: [path] },
  )
  render(
    <AuthProvider initialState={authenticated({ permissions })}>
      <RouterProvider router={router} />
    </AuthProvider>,
  )
}

let consoleSpies: ReturnType<typeof vi.spyOn>[] = []

beforeEach(() => {
  consoleSpies = (['log', 'info', 'debug'] as const).map((level) => vi.spyOn(console, level))
  m(api.getMySummary).mockResolvedValue({
    timezone: 'UTC',
    range: { startDate: '2026-11-30', endDate: '2026-12-29' },
    totals: totals({ reasoning: null }),
    today: totals(),
    thisMonth: totals(),
  })
  m(api.getMyDaily).mockResolvedValue({
    timezone: 'UTC',
    points: [
      { date: '2026-12-28', totals: totals() },
      { date: '2026-12-29', totals: { ...totals(), requests: { ...totals().requests, total: 0, failed: 0 } } },
    ],
  })
  m(api.getMyMonthly).mockResolvedValue({ timezone: 'UTC', points: [{ month: '2026-12', totals: totals() }] })
  m(api.getMyRequests).mockResolvedValue(page([item()]))
  m(api.getAdminSummary).mockResolvedValue({
    timezone: 'UTC',
    range: { startDate: '2026-11-30', endDate: '2026-12-29' },
    totals: totals({}, true),
    activeUsers: 2,
    latencyMs: { avg: 1500, p95: 2900 },
    byModel: [{ provider: 'groq', model: 'openai/gpt-oss-120b', totals: totals({}, true) }],
  })
  m(api.getAdminDaily).mockResolvedValue({ timezone: 'UTC', points: [{ date: '2026-12-29', totals: totals({}, true) }] })
  m(api.getAdminMonthly).mockResolvedValue({ timezone: 'UTC', points: [] })
  m(api.getProviderUsage).mockResolvedValue([
    {
      provider: 'groq',
      model: 'openai/gpt-oss-120b',
      requests: 4,
      failed: 2,
      failureRate: 0.5,
      failuresByCategory: { provider_busy: 1, service_configuration: 1 },
      state: {
        blockedNow: true,
        blockedUntil: '2026-12-29T12:00:00Z',
        consecutiveFailures: 3,
        remainingRequests: 7,
        resetRequestsAt: null,
        remainingTokens: null,
        resetTokensAt: null,
        observedAt: '2026-12-29T11:55:00Z',
      },
    },
  ])
  m(api.getUsageByUser).mockResolvedValue({
    items: [
      {
        user: { id: 'u-1', firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com', isActive: true },
        totals: totals({}, true),
        lastActivityAt: '2026-12-10T10:00:00Z',
      },
      { user: null, totals: totals({}, true), lastActivityAt: '2026-12-09T10:00:00Z' },
    ],
    total: 2,
    page: 1,
    pageSize: 20,
  })
})

afterEach(() => {
  for (const spy of consoleSpies) {
    expect(spy).not.toHaveBeenCalled() // no usage data in the browser console
    spy.mockRestore()
  }
  vi.clearAllMocks()
})

describe('My usage', () => {
  it('shows my totals with reported and estimated tokens apart, and no cost', async () => {
    renderAt('/usage', ['conversations.use'])
    const cards = await screen.findByRole('list', { name: 'Usage in the selected range' }).catch(() =>
      screen.findByLabelText('Usage in the selected range'),
    )
    expect(within(cards).getByText('360')).toBeInTheDocument()
    expect(within(cards).getByText('≈ 1,624 estimated')).toBeInTheDocument()
    expect(within(cards).getByText(/not added to the reported total/)).toBeInTheDocument()
    expect(within(cards).queryByText('Known cost')).not.toBeInTheDocument()
    expect(screen.getByText('Days are in UTC.', { exact: false })).toBeInTheDocument()
    expect(m(api.getMySummary).mock.calls[0]?.[0]).not.toHaveProperty('userId')
  })

  it('shows unknown tokens as Unknown, never 0', async () => {
    m(api.getMySummary).mockResolvedValue({
      timezone: 'UTC',
      range: { startDate: '2026-11-30', endDate: '2026-12-29' },
      totals: totals({ input: null, output: null, total: null }),
      today: totals(),
      thisMonth: totals(),
    })
    renderAt('/usage', [])
    const cards = await screen.findByLabelText('Usage in the selected range')
    expect(within(cards).getAllByText(/Unknown/).length).toBeGreaterThan(0)
    expect(within(cards).queryByText(/^0$/)).not.toBeInTheDocument()
  })

  it('lists the request history with status text and public problem labels, and pages it', async () => {
    m(api.getMyRequests).mockResolvedValue(
      page(
        [item(), item({ status: 'failed', errorCategory: 'service_configuration', tokens: { input: null, output: null, reasoning: null, total: null, estimated: 812 } })],
        41,
      ),
    )
    renderAt('/usage', [])
    const history = await screen.findByRole('region', { name: 'Request history' })
    const table = within(history).getByRole('table')
    expect(within(table).getAllByText('Succeeded').length).toBe(1)
    expect(within(table).getByText('Service problem')).toBeInTheDocument()
    expect(within(table).getByText('≈ 812 estimated')).toBeInTheDocument()
    expect(within(history).getByText('Page 1 of 3')).toBeInTheDocument()

    await userEvent.click(within(history).getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(m(api.getMyRequests).mock.calls.at(-1)?.[0]).toMatchObject({ page: 2 }))
  })

  it('reloads for a preset range and says when there is no usage', async () => {
    m(api.getMyRequests).mockResolvedValue(page([]))
    renderAt('/usage', [])
    expect(await screen.findByText('No requests in this period.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '7 days' }))
    await waitFor(() => {
      const range = m(api.getMySummary).mock.calls.at(-1)?.[0]
      expect(range?.startDate).toBeDefined()
      const days = (Date.parse(range!.endDate!) - Date.parse(range!.startDate!)) / 86_400_000 + 1
      expect(days).toBe(7)
    })
  })

  it('explains an error in frontend words and offers a retry', async () => {
    m(api.getMySummary).mockRejectedValueOnce(new ApiError({ kind: 'http', status: 503, code: 'x', message: SECRET }))
    renderAt('/usage', [])
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Usage reports are temporarily unavailable.')
    expect(alert).not.toHaveTextContent(SECRET)
    await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByLabelText('Usage in the selected range')).toBeInTheDocument()
  })
})

describe('Administrator usage', () => {
  it('is hidden without usage.read, and links appear only with it', async () => {
    renderAt('/admin/usage', ['conversations.use'])
    expect(await screen.findByRole('heading', { name: 'Access denied' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'My usage' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Usage' })).not.toBeInTheDocument()
    expect(api.getAdminSummary).not.toHaveBeenCalled()
  })

  it('shows unknown cost as Unknown with the count, provider state and the deleted-users group', async () => {
    renderAt('/admin/usage', ['usage.read', 'users.read'])
    expect(screen.getByRole('link', { name: 'Usage' })).toBeInTheDocument()
    const cards = await screen.findByLabelText('Usage in the selected range')
    expect(within(cards).getByText('Known cost')).toBeInTheDocument()
    expect(within(cards).getByText(/5 requests have no verified price/)).toBeInTheDocument()

    const health = screen.getByRole('region', { name: 'Provider health' })
    expect(within(health).getByText(/Paused until/)).toBeInTheDocument()
    expect(within(health).getByText(/Assistant busy: 1 · Service problem: 1/)).toBeInTheDocument()

    const users = await screen.findByRole('region', { name: 'Usage by user' })
    expect(within(users).getByRole('link', { name: /Ada Lovelace/ })).toHaveAttribute('href', '/admin/usage/users/u-1')
    expect(within(users).getByText('Deleted users')).toBeInTheDocument()

    await userEvent.selectOptions(within(users).getByLabelText('Sort by'), 'failed')
    await waitFor(() => expect(m(api.getUsageByUser).mock.calls.at(-1)?.[0]).toMatchObject({ sort: 'failed' }))
    await userEvent.type(within(users).getByLabelText('Search'), 'ada{Enter}')
    await waitFor(() => expect(m(api.getUsageByUser).mock.calls.at(-1)?.[0]).toMatchObject({ search: 'ada', page: 1 }))
  })

  it('leaves out the per-user table without users.read', async () => {
    renderAt('/admin/usage', ['usage.read'])
    expect(await screen.findByLabelText('Usage in the selected range')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Usage by user' })).not.toBeInTheDocument()
    expect(api.getUsageByUser).not.toHaveBeenCalled()
  })

  it('still shows the no-access text when the backend refuses a stale permission', async () => {
    m(api.getAdminSummary).mockRejectedValue(new ApiError({ kind: 'http', status: 403, code: 'permission_denied', message: SECRET }))
    renderAt('/admin/usage', ['usage.read'])
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("You don't have access to these usage reports.")
    expect(within(alert).queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  })

  it("shows one user's usage with raw error kinds and per-request cost", async () => {
    m(api.getUserUsage).mockResolvedValue({
      timezone: 'UTC',
      range: { startDate: '2026-11-30', endDate: '2026-12-29' },
      user: { id: 'u-1', firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com', isActive: true },
      summary: totals({}, true),
      days: [],
      requests: page([
        item({ status: 'failed', errorCategory: 'provider_busy', errorKind: 'rate_limit', cost: null }),
        item({ cost: { amount: '0.0001', currency: 'USD', basis: 'provider_tokens' }, errorKind: null }),
      ]),
    })
    renderAt('/admin/usage/users/u-1', ['usage.read', 'users.read'])
    expect(await screen.findByRole('heading', { name: 'Ada Lovelace' })).toBeInTheDocument()
    const table = within(screen.getByRole('region', { name: 'Request history' })).getByRole('table')
    expect(within(table).getByText('Assistant busy (rate_limit)')).toBeInTheDocument()
    expect(within(table).getByText('$0.0001')).toBeInTheDocument()
    expect(within(table).getByText('Unknown')).toBeInTheDocument()
    expect(m(api.getUserUsage).mock.calls[0]?.[0]).toBe('u-1')
  })
})
