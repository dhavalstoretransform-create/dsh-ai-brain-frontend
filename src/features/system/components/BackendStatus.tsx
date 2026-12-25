import { Button } from '@/components/ui/Button'
import type { ApiError } from '@/services/api-error'
import { useBackendHealth } from '../hooks/useBackendHealth'

const dot = {
  checking: 'bg-amber-400 animate-pulse',
  online: 'bg-emerald-500',
  offline: 'bg-rose-500',
} as const

/** Frontend-written wording only: the backend's error text is never shown to users. */
function describeHealthError(error: ApiError): string {
  // Network and timeout messages are written by toApiError, not by the backend.
  if (error.kind === 'network' || error.kind === 'timeout') return error.message
  if (error.status !== undefined && error.status >= 500) {
    return 'The service is temporarily unavailable. Please try again shortly.'
  }
  return 'The health check failed. Please try again.'
}

export function BackendStatus() {
  const { state, retry } = useBackendHealth()

  return (
    <section
      aria-labelledby="backend-status-heading"
      className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm"
    >
      <h2 id="backend-status-heading" className="text-base font-semibold text-slate-900">
        Backend connection
      </h2>

      <div role="status" aria-live="polite" className="mt-4 flex items-start gap-3">
        <span aria-hidden="true" className={`mt-1.5 size-3 shrink-0 rounded-full ${dot[state.status]}`} />
        <div className="min-w-0 text-sm">
          {state.status === 'checking' && <p className="text-slate-700">Checking connection…</p>}

          {state.status === 'online' && (
            <>
              <p className="font-medium text-emerald-700">Connected</p>
              <p className="text-slate-600">
                {state.data.application} v{state.data.version} is {state.data.status}.
              </p>
            </>
          )}

          {state.status === 'offline' && (
            <>
              <p className="font-medium text-rose-700">Unable to connect</p>
              <p className="text-slate-600">{describeHealthError(state.error)}</p>
              {state.error.requestId && (
                <p className="mt-1 text-xs text-slate-500">Reference: {state.error.requestId}</p>
              )}
            </>
          )}
        </div>
      </div>

      {state.status === 'offline' && (
        <Button variant="secondary" className="mt-4" onClick={retry}>
          Retry
        </Button>
      )}
    </section>
  )
}
