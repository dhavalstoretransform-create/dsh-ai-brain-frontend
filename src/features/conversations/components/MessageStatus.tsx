import { ApiError } from '@/services/api-error'
import {
  classifyError,
  describeConversationError,
  describeRestoreError,
  describeTurnActionError,
  describeTurnStatus,
  readRetryable,
} from '../errors'
import type { PendingMessage } from '../hooks/useMessageSender'
import type { RestoreState, TrackedTurn } from '../hooks/useTurns'
import { BubbleFrame } from './MessageBubble'

const action =
  'rounded px-2 py-1 font-semibold text-white underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-60'

function Flag() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="mr-1 inline size-3.5 -translate-y-px text-amber-300">
      <path fillRule="evenodd" d="M8.48 2.75a1.7 1.7 0 0 1 3.04 0l6.28 11.9A1.7 1.7 0 0 1 16.28 17H3.72a1.7 1.7 0 0 1-1.52-2.35l6.28-11.9ZM10 6.5a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 10 6.5Zm0 7.75a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z" clipRule="evenodd" />
    </svg>
  )
}

const UNKNOWN_TEXT =
  'We could not confirm that this message arrived. It may already have been saved. Sending it again will not create a second copy.'
const SERVER_UNKNOWN_TEXT =
  'The service is temporarily unavailable, so we could not confirm that this message arrived. It may already have been saved. Sending it again will not create a second copy.'

/** A server error (5xx) gets its own lead-in; the outcome is still unknown, never "not sent". */
function unknownText(error: unknown): string {
  return error instanceof ApiError && error.kind === 'http' && error.status !== undefined && error.status >= 500
    ? SERVER_UNKNOWN_TEXT
    : UNKNOWN_TEXT
}

/** The state of a message the backend has not confirmed: sending, outcome unknown, or not sent. */
export function MessageStatus({ message }: { message: PendingMessage }) {
  if (message.status === 'sending') {
    return <span className="text-indigo-100">Sending…</span>
  }
  if (message.status === 'unknown') {
    return (
      <span className="text-white">
        <Flag />
        <strong className="font-semibold">Not confirmed.</strong> {unknownText(message.error)}
      </span>
    )
  }
  return (
    <span className="text-white">
      <Flag />
      <strong className="font-semibold">Not sent.</strong> {describeConversationError(message.error)}
    </span>
  )
}

interface PendingMessageBubbleProps {
  message: PendingMessage
  /** Disabled while another message is being sent. */
  busy: boolean
  onResend: () => void
  onEdit: () => void
}

/**
 * A submitted message awaiting confirmation. An unknown outcome offers only "Send again" (same
 * client id, so it is stored at most once); editing it could store two different messages.
 */
export function PendingMessageBubble({ message, busy, onResend, onEdit }: PendingMessageBubbleProps) {
  const settled = message.status !== 'sending'
  // A refusal the backend marks not retryable (429 usage_limit_reached) offers Edit only.
  const canSendAgain = readRetryable(message.error) !== false
  return (
    <BubbleFrame
      role="user"
      muted={message.status === 'sending'}
      flagged={settled}
      footer={
        <div className="mt-1.5 text-[12px] leading-snug">
          <p role={message.status === 'sending' ? undefined : 'alert'}>
            <MessageStatus message={message} />
          </p>
          {settled && (
            <div className="-ml-2 mt-1 flex flex-wrap gap-1">
              {canSendAgain && (
                <button type="button" className={action} onClick={onResend} disabled={busy}>
                  Send again
                </button>
              )}
              {message.status === 'failed' && (
                <button type="button" className={action} onClick={onEdit} disabled={busy}>
                  Edit
                </button>
              )}
            </div>
          )}
        </div>
      }
    >
      <p className="break-words whitespace-pre-wrap">
        {message.content}
      </p>
    </BubbleFrame>
  )
}

interface TurnStatusLineProps {
  tracked: TrackedTurn
  /** False when the backend has said replies are off: a retry would be refused. */
  canRetry: boolean
  /** A message is being sent: retrying now would only meet a conflict. */
  sendInFlight: boolean
  onRetry: () => void
  onCancel: () => void
  onRefresh: () => void
}

/**
 * The state of the turn answering a stored user message, shown under that message. Only what the
 * backend reported: no progress is simulated, and nothing is refreshed on a timer. Retry appears
 * only when the backend marks the turn `retryable`; Cancel and "Check again" only while it is in
 * flight. Attempt counts and turn ids are never shown.
 */
export function TurnStatusLine({ tracked, canRetry, sendInFlight, onRetry, onCancel, onRefresh }: TurnStatusLineProps) {
  const { turn, busy, error } = tracked
  const text = describeTurnStatus(turn)
  const inFlight = turn.status === 'pending' || turn.status === 'processing'
  const showRetry = turn.status === 'failed' && turn.retryable && canRetry
  if (!text && !error) return null
  return (
    <div className="mt-1.5 text-[12px] leading-snug">
      {text && (
        <p aria-live="polite" className="text-indigo-50">
          {turn.status === 'failed' && <Flag />}
          {text}
        </p>
      )}
      {error && error.cause != null && (
        <p role="alert" className="mt-0.5 text-white">
          <Flag />
          {describeTurnActionError(error.action, error.cause)}
        </p>
      )}
      {(showRetry || inFlight) && (
        <div className="-ml-2 mt-1 flex flex-wrap gap-1">
          {showRetry && (
            <button type="button" className={action} onClick={onRetry} disabled={busy !== null || sendInFlight}>
              {busy === 'retry' ? 'Retrying…' : 'Retry reply'}
            </button>
          )}
          {inFlight && (
            <>
              <button type="button" className={action} onClick={onRefresh} disabled={busy !== null}>
                {busy === 'refresh' ? 'Checking…' : 'Check again'}
              </button>
              <button type="button" className={action} onClick={onCancel} disabled={busy !== null}>
                {busy === 'cancel' ? 'Cancelling…' : 'Cancel reply'}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * The latest turn's restore, under the history: announced while it runs, and on failure an alert
 * with "Try again". The messages themselves are already shown either way.
 */
export function RestoreNotice({ state, onRetry }: { state: RestoreState; onRetry: () => void }) {
  if (state.status === 'loading') {
    return (
      <span role="status" className="sr-only">
        Checking the latest reply
      </span>
    )
  }
  if (state.status !== 'error') return null
  const session = classifyError(state.error) === 'session'
  return (
    <div className="px-4 pb-2 sm:px-6">
      <div role="alert" className="flex items-start gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
        <p className="min-w-0 flex-1">{describeRestoreError(state.error)}</p>
        {!session && (
          <button
            type="button"
            onClick={onRetry}
            className="shrink-0 rounded font-semibold text-amber-900 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-amber-700"
          >
            Try again
          </button>
        )}
      </div>
    </div>
  )
}
