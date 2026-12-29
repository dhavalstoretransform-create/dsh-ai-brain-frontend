import { classifyError, describeCapabilitiesError } from '../errors'
import type { CapabilitiesView } from '../hooks/useCapabilities'

export const REPLIES_UNAVAILABLE_TEXT =
  'Conversation messaging is available, but assistant replies are currently unavailable.'

/**
 * What the backend's capabilities say about replies, shown under the conversation header from the
 * moment it opens (before any message is sent):
 *
 * - unavailable: an informational note; sending stays available and no reply is ever simulated;
 * - available: nothing (a reply is still not promised: the send result and turn decide);
 * - unknown, loading: announced to screen readers only;
 * - unknown, failed: a notice with "Try again" (none for an ended session). It never implies that
 *   replies are on. When the failure follows a refusal the screen already announced as an alert
 *   (a 403 on a send or reply action), `alreadyAnnounced` makes it a polite status instead, so
 *   the same refusal is not announced twice.
 */
export function CapabilitiesNotice({
  capabilities,
  alreadyAnnounced = false,
}: {
  capabilities: CapabilitiesView
  alreadyAnnounced?: boolean
}) {
  if (capabilities.availability === 'unavailable') {
    return (
      <div className="shrink-0 border-b border-sky-100 bg-sky-50 px-4 py-2 sm:px-6">
        <p role="note" className="mx-auto w-full max-w-3xl text-sm text-sky-900">
          {REPLIES_UNAVAILABLE_TEXT}
        </p>
      </div>
    )
  }
  if (capabilities.availability === 'available') return null
  if (capabilities.loading) {
    return (
      <span role="status" className="sr-only">
        Checking whether assistant replies are available
      </span>
    )
  }
  if (capabilities.error == null) return null
  const session = classifyError(capabilities.error) === 'session'
  return (
    <div className="shrink-0 border-b border-amber-100 bg-amber-50 px-4 py-2 sm:px-6">
      <div
        role={alreadyAnnounced ? 'status' : 'alert'}
        className="mx-auto flex w-full max-w-3xl items-start gap-2 text-sm text-amber-800"
      >
        <p className="min-w-0 flex-1">{describeCapabilitiesError(capabilities.error)}</p>
        {!session && (
          <button
            type="button"
            onClick={capabilities.refresh}
            className="shrink-0 rounded font-semibold text-amber-900 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-amber-700"
          >
            Try again
          </button>
        )}
      </div>
    </div>
  )
}
