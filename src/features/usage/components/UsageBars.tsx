import { formatCount } from '../format'
import type { BarPoint } from '../series'

/**
 * Requests per day or month as simple bars. The bars are decoration (hidden from screen readers); the
 * same figures are in a table that screen readers use, and in the text summary.
 */
export function UsageBars({ title, points, note }: { title: string; points: BarPoint[]; note?: string }) {
  const max = Math.max(1, ...points.map((p) => p.requests))
  const total = points.reduce((sum, p) => sum + p.requests, 0)
  return (
    <section aria-label={title} className="rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="text-base font-semibold text-slate-900">{title}</h2>
      <p className="mt-1 text-sm text-slate-600">
        {formatCount(total)} requests in {formatCount(points.length)} {points.length === 1 ? 'period' : 'periods'}.
        {note && ` ${note}`}
      </p>
      {total === 0 ? (
        <p className="mt-4 text-sm text-slate-600">No usage in this period.</p>
      ) : (
        <div aria-hidden="true" className="mt-4 overflow-x-auto">
          <div className="flex h-32 min-w-full items-end gap-1" style={{ width: `${Math.max(points.length * 14, 100)}px` }}>
            {points.map((p) => (
              <div key={p.label} className="flex h-full flex-1 flex-col justify-end" title={`${p.label}: ${p.requests}`}>
                <div className="rounded-t bg-indigo-500" style={{ height: `${(p.requests / max) * 100}%` }}>
                  {p.failed > 0 && (
                    <div className="rounded-t bg-amber-500" style={{ height: `${(p.failed / p.requests) * 100}%` }} />
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Period</th>
            <th scope="col">Requests</th>
            <th scope="col">Failed</th>
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.label}>
              <th scope="row">{p.label}</th>
              <td>{p.requests}</td>
              <td>{p.failed}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
