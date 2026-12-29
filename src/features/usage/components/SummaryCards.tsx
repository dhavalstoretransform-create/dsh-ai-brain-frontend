import { estimatedText, formatCost, formatCount, formatTokens } from '../format'
import type { UsageTotals } from '../types'

function Card({ title, value, children }: { title: string; value: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <dt className="text-sm font-medium text-slate-600">{title}</dt>
      <dd className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">{value}</dd>
      {children && <dd className="mt-1 text-xs leading-snug text-slate-600">{children}</dd>}
    </div>
  )
}

/** Request, token and (administrators only) cost totals. Unknown reads "Unknown", never 0. */
export function SummaryCards({ totals, label }: { totals: UsageTotals; label: string }) {
  const { requests, tokens, cost } = totals
  const estimated = estimatedText(tokens.estimated)
  return (
    <dl aria-label={label} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Card title="Requests" value={formatCount(requests.total)}>
        {formatCount(requests.succeeded)} succeeded · {formatCount(requests.failed)} failed
        {requests.cancelled > 0 && ` · ${formatCount(requests.cancelled)} cancelled`}
        {requests.unknownOutcome > 0 && ` · ${formatCount(requests.unknownOutcome)} outcome unknown`}
        {requests.inProgress > 0 && ` · ${formatCount(requests.inProgress)} in progress`}
      </Card>
      <Card title="Tokens reported" value={formatTokens(tokens.total)}>
        Input {formatTokens(tokens.input)} · Output {formatTokens(tokens.output)}
        {tokens.reasoning !== null && ` (reasoning ${formatCount(tokens.reasoning)})`}
      </Card>
      <Card title="Tokens estimated" value={estimated ?? 'None'}>
        {tokens.rowsEstimatedOnly > 0
          ? `${formatCount(tokens.rowsEstimatedOnly)} requests reported no usage; this is an upper bound, not added to the reported total.`
          : 'Every request reported its usage.'}
      </Card>
      {cost && (
        <Card title="Known cost" value={formatCost(cost.known, cost.currency)}>
          {cost.unknownCostRequests > 0
            ? `${formatCount(cost.unknownCostRequests)} requests have no verified price, so their cost is unknown.`
            : 'Every finished request has a verified price.'}
        </Card>
      )}
    </dl>
  )
}
