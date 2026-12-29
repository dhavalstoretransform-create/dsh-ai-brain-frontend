import { describeConversationError, describeTurnActionError, describeTurnStatus } from '../errors'
import type { PendingMessage } from '../hooks/useMessageSender'
import type { TrackedTurn } from '../hooks/useTurns'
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

/** The state of a message the backend has not confirmed: sending, outcome unknown, or not sent. */
export function MessageStatus({ message }: { message: PendingMessage }) {
  if (message.status === 'sending') {
    return <span className="text-indigo-100">Sending…</span>
  }
  if (message.status === 'unknown') {
    return (
      <span className="text-white">
        <Flag />
        <strong className="font-semibold">Not confirmed.</strong> {UNKNOWN_TEXT}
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
              <button type="button" className={action} onClick={onResend} disabled={busy}>
                Send again
              </button>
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
