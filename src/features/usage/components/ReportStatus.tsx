import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { describeUsageError } from '../errors'
import type { ReportState } from '../hooks/useReport'

/** Loading and error states shared by the usage screens. Renders nothing once data is ready. */
export function ReportStatus<T>({ state, onRetry, what }: { state: ReportState<T>; onRetry: () => void; what: string }) {
  if (state.status === 'loading' && state.data === null) return <Spinner label={`Loading ${what}`} />
  if (state.status === 'error') {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md bg-red-50 p-3 text-sm text-red-800">
        <span>{describeUsageError(state.error)}</span>
        {state.error.status !== 403 && state.error.status !== 404 && (
          <Button variant="secondary" onClick={onRetry}>
            Try again
          </Button>
        )}
      </div>
    )
  }
  return null
}
