import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { useAuth } from '@/features/authentication/auth-context'
import { getAdminDaily, getAdminMonthly, getAdminSummary, getProviderUsage, getUsageByUser } from '../api'
import { RangePicker } from '../components/RangePicker'
import { ReportStatus } from '../components/ReportStatus'
import { SummaryCards } from '../components/SummaryCards'
import { UsageBars } from '../components/UsageBars'
import { categoryText, formatCost, formatCount, formatDuration, formatInstant, formatTokens } from '../format'
import { useReport } from '../hooks/useReport'
import { dayBars, monthBars, presetRange, zoneNote } from '../series'
import type { DayRange, Purpose, UserSort } from '../types'

const PURPOSES: { value: Purpose; label: string }[] = [
  { value: 'conversation_answer', label: 'Conversations' },
  { value: 'evaluation', label: 'Evaluations' },
  { value: 'smoke_test', label: 'Smoke tests' },
  { value: 'all', label: 'All' },
]

const SORTS: { value: UserSort; label: string }[] = [
  { value: 'requests', label: 'Requests' },
  { value: 'tokens', label: 'Tokens' },
  { value: 'failed', label: 'Failures' },
  { value: 'cost', label: 'Cost' },
  { value: 'last_activity', label: 'Last activity' },
]

const selectClass = 'ml-2 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm'

/** Everyone's usage. Needs usage.read; the per-user table also needs users.read (the backend checks both). */
export function AdminUsagePage() {
  const { hasPermission } = useAuth()
  const canSeeUsers = hasPermission('users.read')
  const [range, setRange] = useState<DayRange>(() => presetRange(30))
  const [purpose, setPurpose] = useState<Purpose>('conversation_answer')
  const filters = { ...range, purpose }
  const key = `${range.startDate}/${range.endDate}/${purpose}`

  const overview = useReport(async (signal) => {
    const [summary, daily, providers] = await Promise.all([
      getAdminSummary(filters, signal),
      getAdminDaily(filters, signal),
      getProviderUsage(range, signal),
    ])
    return { summary, daily, providers }
  }, key)
  const monthly = useReport((signal) => getAdminMonthly({ purpose }, signal), purpose)

  const data = overview.state.data
  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Usage</h1>
        <p className="text-sm text-slate-600">Assistant requests across all users. Costs show only with a verified price.</p>
      </header>
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <RangePicker value={range} onChange={setRange} />
        <label className="text-sm text-slate-700">
          Purpose
          <select value={purpose} onChange={(e) => setPurpose(e.target.value as Purpose)} className={selectClass}>
            {PURPOSES.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <ReportStatus state={overview.state} onRetry={overview.reload} what="usage" />
      {data && (
        <>
          <p className="text-sm text-slate-600">
            {formatCount(data.summary.activeUsers)} active users · average duration{' '}
            {formatDuration(data.summary.latencyMs.avg)} · 95th percentile {formatDuration(data.summary.latencyMs.p95)}
          </p>
          <SummaryCards totals={data.summary.totals} label="Usage in the selected range" />
          <UsageBars title="Requests per day" points={dayBars(data.daily.points)} note={zoneNote(data.daily.timezone)} />
          <section aria-label="Usage by model" className="rounded-lg border border-slate-200 bg-white p-4">
            <h2 className="text-base font-semibold text-slate-900">By model</h2>
            {data.summary.byModel.length === 0 ? (
              <p className="mt-3 text-sm text-slate-600">No usage in this period.</p>
            ) : (
              <table className="mt-3 w-full text-left text-sm">
                <thead className="text-xs uppercase text-slate-500">
                  <tr>
                    <th scope="col" className="py-2 pr-3 font-medium">Model</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Requests</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Tokens</th>
                    <th scope="col" className="py-2 font-medium">Known cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.summary.byModel.map((m) => (
                    <tr key={`${m.provider}/${m.model}`}>
                      <td className="py-2 pr-3 break-all">{m.provider} · {m.model}</td>
                      <td className="py-2 pr-3">{formatCount(m.totals.requests.total)}</td>
                      <td className="py-2 pr-3">{formatTokens(m.totals.tokens.total)}</td>
                      <td className="py-2">{formatCost(m.totals.cost?.known ?? null, m.totals.cost?.currency ?? 'USD')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
          <section aria-label="Provider health" className="rounded-lg border border-slate-200 bg-white p-4">
            <h2 className="text-base font-semibold text-slate-900">Provider health</h2>
            <p className="mt-1 text-xs text-slate-600">
              Requests refused before reaching the provider (usage limits, capacity) are not recorded here.
            </p>
            {data.providers.length === 0 ? (
              <p className="mt-3 text-sm text-slate-600">No provider activity recorded.</p>
            ) : (
              <ul className="mt-3 space-y-3 text-sm">
                {data.providers.map((p) => (
                  <li key={`${p.provider}/${p.model}`} className="space-y-1">
                    <p className="font-medium break-all">
                      {p.provider} · {p.model}:{' '}
                      {p.state?.blockedNow ? (
                        <span className="text-red-700">Paused until {formatInstant(p.state.blockedUntil ?? '')}</span>
                      ) : (
                        <span className="text-emerald-700">Available</span>
                      )}
                    </p>
                    <p className="text-slate-600">
                      {formatCount(p.requests)} requests · {formatCount(p.failed)} failed
                      {p.failureRate !== null && ` (${Math.round(p.failureRate * 100)}%)`}
                      {p.state && ` · ${formatCount(p.state.consecutiveFailures)} failures in a row`}
                      {p.state?.remainingRequests != null && ` · ${formatCount(p.state.remainingRequests)} requests left`}
                    </p>
                    {Object.keys(p.failuresByCategory).length > 0 && (
                      <p className="text-slate-600">
                        {Object.entries(p.failuresByCategory)
                          .map(([category, n]) => `${categoryText(category)}: ${formatCount(n)}`)
                          .join(' · ')}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
      <ReportStatus state={monthly.state} onRetry={monthly.reload} what="monthly usage" />
      {monthly.state.data && (
        <UsageBars
          title="Requests per month"
          points={monthBars(monthly.state.data.points)}
          note={`Months are in ${monthly.state.data.timezone}.`}
        />
      )}
      {canSeeUsers && <UsersTable range={range} purpose={purpose} />}
    </div>
  )
}

function UsersTable({ range, purpose }: { range: DayRange; purpose: Purpose }) {
  const [sort, setSort] = useState<UserSort>('requests')
  const [search, setSearch] = useState('')
  const [applied, setApplied] = useState('')
  const [page, setPage] = useState(1)
  const key = `${range.startDate}/${range.endDate}/${purpose}/${sort}/${applied}/${page}`
  const users = useReport(
    (signal) => getUsageByUser({ ...range, purpose, sort, search: applied || undefined, page }, signal),
    key,
  )
  const data = users.state.data
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1

  return (
    <section aria-label="Usage by user" className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="text-base font-semibold text-slate-900">By user</h2>
      <div className="flex flex-wrap items-end gap-3">
        <form
          className="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            setApplied(search.trim())
            setPage(1)
          }}
        >
          <label className="text-sm text-slate-700">
            Search
            <input
              type="search"
              value={search}
              maxLength={100}
              onChange={(e) => setSearch(e.target.value)}
              className="ml-2 rounded-md border border-slate-300 px-2 py-1.5 text-sm"
            />
          </label>
          <Button type="submit" variant="secondary">
            Search
          </Button>
        </form>
        <label className="text-sm text-slate-700">
          Sort by
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as UserSort)
              setPage(1)
            }}
            className={selectClass}
          >
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <ReportStatus state={users.state} onRetry={users.reload} what="usage by user" />
      {data && data.items.length === 0 && <p className="text-sm text-slate-600">No usage in this period.</p>}
      {data && data.items.length > 0 && (
        <ul className="divide-y divide-slate-100 text-sm">
          {data.items.map((row) => (
            <li key={row.user?.id ?? 'deleted'} className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:justify-between">
              {row.user ? (
                <Link to={`/admin/usage/users/${row.user.id}`} className="font-medium text-indigo-700 hover:underline">
                  {row.user.firstName} {row.user.lastName}
                  <span className="ml-2 font-normal text-slate-600">{row.user.email}</span>
                  {!row.user.isActive && <span className="ml-2 text-xs text-slate-500">(inactive)</span>}
                </Link>
              ) : (
                <span className="font-medium text-slate-700">Deleted users</span>
              )}
              <span className="text-slate-600">
                {formatCount(row.totals.requests.total)} requests · {formatCount(row.totals.requests.failed)} failed ·{' '}
                {formatTokens(row.totals.tokens.total)} tokens ·{' '}
                {formatCost(row.totals.cost?.known ?? null, row.totals.cost?.currency ?? 'USD')}
              </span>
            </li>
          ))}
        </ul>
      )}
      {data && data.total > data.pageSize && (
        <nav aria-label="User pages" className="flex items-center justify-between text-sm">
          <Button variant="secondary" onClick={() => setPage(page - 1)} disabled={page <= 1}>
            Previous
          </Button>
          <span className="text-slate-600">
            Page {page} of {pages}
          </span>
          <Button variant="secondary" onClick={() => setPage(page + 1)} disabled={page >= pages}>
            Next
          </Button>
        </nav>
      )}
    </section>
  )
}
