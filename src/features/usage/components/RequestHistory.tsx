import { Button } from '@/components/ui/Button'
import {
  STATUS_TEXT,
  categoryText,
  estimatedText,
  formatCost,
  formatDuration,
  formatInstant,
  formatTokens,
} from '../format'
import type { Page, RequestItem, UsageStatus } from '../types'

const STATUS_STYLE: Record<UsageStatus, string> = {
  succeeded: 'bg-emerald-50 text-emerald-800 ring-emerald-600/20',
  failed: 'bg-red-50 text-red-800 ring-red-600/20',
  cancelled: 'bg-slate-100 text-slate-700 ring-slate-500/20',
  unknown_outcome: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  in_progress: 'bg-indigo-50 text-indigo-800 ring-indigo-600/20',
}

const STATUS_ICON: Record<UsageStatus, string> = {
  succeeded: '✓',
  failed: '✕',
  cancelled: '–',
  unknown_outcome: '?',
  in_progress: '…',
}

/** Status as text plus an icon, never colour alone. */
export function StatusBadge({ status }: { status: UsageStatus }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUS_STYLE[status]}`}>
      <span aria-hidden="true">{STATUS_ICON[status]}</span>
      {STATUS_TEXT[status]}
    </span>
  )
}

function tokensText(item: RequestItem): string {
  return estimatedText(item.tokens.estimated) ?? formatTokens(item.tokens.total)
}

function problemText(item: RequestItem, showErrorKind: boolean): string {
  const category = categoryText(item.errorCategory)
  if (!category) return '—'
  return showErrorKind && item.errorKind ? `${category} (${item.errorKind})` : category
}

interface RequestHistoryProps {
  page: Page<RequestItem>
  onPage: (page: number) => void
  busy?: boolean
  /** Administrator view: raw error kinds and per-request cost. */
  detailed?: boolean
}

/** Newest first. A table on wider screens, a list on phones. */
export function RequestHistory({ page, onPage, busy = false, detailed = false }: RequestHistoryProps) {
  const pages = Math.max(1, Math.ceil(page.total / page.pageSize))
  return (
    <section aria-label="Request history" className="rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="text-base font-semibold text-slate-900">Request history</h2>
      {page.items.length === 0 ? (
        <p className="mt-3 text-sm text-slate-600">No requests in this period.</p>
      ) : (
        <>
          <table className="mt-3 hidden w-full text-left text-sm sm:table">
            <thead className="text-xs uppercase text-slate-500">
              <tr>
                <th scope="col" className="py-2 pr-3 font-medium">Time</th>
                <th scope="col" className="py-2 pr-3 font-medium">Model</th>
                <th scope="col" className="py-2 pr-3 font-medium">Status</th>
                <th scope="col" className="py-2 pr-3 font-medium">Tokens</th>
                <th scope="col" className="py-2 pr-3 font-medium">Duration</th>
                <th scope="col" className="py-2 pr-3 font-medium">Problem</th>
                {detailed && <th scope="col" className="py-2 font-medium">Cost</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {page.items.map((item, index) => (
                <tr key={`${item.createdAt}-${index}`}>
                  <td className="py-2 pr-3 whitespace-nowrap">{formatInstant(item.createdAt)}</td>
                  <td className="py-2 pr-3 break-all">{item.model}</td>
                  <td className="py-2 pr-3"><StatusBadge status={item.status} /></td>
                  <td className="py-2 pr-3 whitespace-nowrap">{tokensText(item)}</td>
                  <td className="py-2 pr-3 whitespace-nowrap">{formatDuration(item.durationMs)}</td>
                  <td className="py-2 pr-3">{problemText(item, detailed)}</td>
                  {detailed && (
                    <td className="py-2 whitespace-nowrap">
                      {formatCost(item.cost?.amount ?? null, item.cost?.currency ?? 'USD')}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="mt-3 divide-y divide-slate-100 sm:hidden">
            {page.items.map((item, index) => (
              <li key={`${item.createdAt}-${index}`} className="space-y-1 py-2 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span>{formatInstant(item.createdAt)}</span>
                  <StatusBadge status={item.status} />
                </div>
                <p className="text-slate-600">
                  {tokensText(item)} tokens · {formatDuration(item.durationMs)}
                  {item.errorCategory && ` · ${problemText(item, detailed)}`}
                </p>
              </li>
            ))}
          </ul>
        </>
      )}
      {page.total > page.pageSize && (
        <nav aria-label="Request history pages" className="mt-3 flex items-center justify-between gap-2 text-sm">
          <Button variant="secondary" onClick={() => onPage(page.page - 1)} disabled={busy || page.page <= 1}>
            Previous
          </Button>
          <span className="text-slate-600">
            Page {page.page} of {pages}
          </span>
          <Button variant="secondary" onClick={() => onPage(page.page + 1)} disabled={busy || page.page >= pages}>
            Next
          </Button>
        </nav>
      )}
    </section>
  )
}
