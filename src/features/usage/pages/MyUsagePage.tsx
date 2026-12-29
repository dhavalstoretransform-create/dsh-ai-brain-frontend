import { useState } from 'react'
import { getMyDaily, getMyMonthly, getMyRequests, getMySummary } from '../api'
import { RangePicker } from '../components/RangePicker'
import { ReportStatus } from '../components/ReportStatus'
import { RequestHistory } from '../components/RequestHistory'
import { SummaryCards } from '../components/SummaryCards'
import { UsageBars } from '../components/UsageBars'
import { formatCount } from '../format'
import { useReport } from '../hooks/useReport'
import { dayBars, monthBars, presetRange, zoneNote } from '../series'
import type { DayRange } from '../types'

/** The signed-in user's own usage. The backend scopes every figure to the caller. */
export function MyUsagePage() {
  const [range, setRange] = useState<DayRange>(() => presetRange(30))
  const [page, setPage] = useState(1)
  const key = `${range.startDate}/${range.endDate}`

  const overview = useReport(async (signal) => {
    const [summary, daily] = await Promise.all([getMySummary(range, signal), getMyDaily(range, signal)])
    return { summary, daily }
  }, key)
  const monthly = useReport((signal) => getMyMonthly(signal), 'monthly')
  const history = useReport((signal) => getMyRequests({ ...range, page }, signal), `${key}/${page}`)

  function changeRange(next: DayRange) {
    setRange(next)
    setPage(1)
  }

  const data = overview.state.data
  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">My usage</h1>
        <p className="text-sm text-slate-600">
          Requests the assistant made to answer your messages. No message text is kept here.
        </p>
      </header>
      <RangePicker value={range} onChange={changeRange} />
      <ReportStatus state={overview.state} onRetry={overview.reload} what="your usage" />
      {data && (
        <>
          <p className="text-sm text-slate-600">
            Today: {formatCount(data.summary.today.requests.total)} requests · This month:{' '}
            {formatCount(data.summary.thisMonth.requests.total)} requests
          </p>
          <SummaryCards totals={data.summary.totals} label="Usage in the selected range" />
          <UsageBars title="Requests per day" points={dayBars(data.daily.points)} note={zoneNote(data.daily.timezone)} />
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
      <ReportStatus state={history.state} onRetry={history.reload} what="request history" />
      {history.state.data && (
        <RequestHistory page={history.state.data} onPage={setPage} busy={history.state.status === 'loading'} />
      )}
    </div>
  )
}
