import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { getUserUsage } from '../api'
import { RangePicker } from '../components/RangePicker'
import { ReportStatus } from '../components/ReportStatus'
import { RequestHistory } from '../components/RequestHistory'
import { SummaryCards } from '../components/SummaryCards'
import { UsageBars } from '../components/UsageBars'
import { useReport } from '../hooks/useReport'
import { dayBars, presetRange, zoneNote } from '../series'
import type { DayRange } from '../types'

/** One user's usage, for holders of usage.read and users.read (checked by the backend). */
export function AdminUserUsagePage() {
  const { userId = '' } = useParams()
  const [range, setRange] = useState<DayRange>(() => presetRange(30))
  const [page, setPage] = useState(1)
  const usage = useReport(
    (signal) => getUserUsage(userId, { ...range, page }, signal),
    `${userId}/${range.startDate}/${range.endDate}/${page}`,
  )
  const data = usage.state.data

  return (
    <div className="space-y-6">
      <Link to="/admin/usage" className="text-sm text-indigo-700 hover:underline">
        ← All usage
      </Link>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          {data ? `${data.user.firstName} ${data.user.lastName}` : 'User usage'}
        </h1>
        {data && <p className="text-sm text-slate-600">{data.user.email}</p>}
      </header>
      <RangePicker
        value={range}
        onChange={(next) => {
          setRange(next)
          setPage(1)
        }}
      />
      <ReportStatus state={usage.state} onRetry={usage.reload} what="this user's usage" />
      {data && (
        <>
          <SummaryCards totals={data.summary} label="Usage in the selected range" />
          <UsageBars title="Requests per day" points={dayBars(data.days)} note={zoneNote(data.timezone)} />
          <RequestHistory page={data.requests} onPage={setPage} busy={usage.state.status === 'loading'} detailed />
        </>
      )}
    </div>
  )
}
