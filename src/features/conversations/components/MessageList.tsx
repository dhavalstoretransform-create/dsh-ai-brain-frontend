import { useLayoutEffect, useRef } from 'react'
import { Button } from '@/components/ui/Button'
import { describeConversationError } from '../errors'
import type { PendingMessage } from '../hooks/useMessageSender'
import type { TrackedTurn } from '../hooks/useTurns'
import type { Message } from '../types'
import { InlineError } from './ConversationStates'
import { MessageBubble } from './MessageBubble'
import { PendingMessageBubble, TurnStatusLine } from './MessageStatus'

interface MessageListProps {
  messages: Message[]
  pending: PendingMessage[]
  /** Known turns by the id of the user message each answers (see `useTurns`). */
  turns?: Readonly<Record<string, TrackedTurn>>
  onRetryTurn?: (turnId: string) => void
  onCancelTurn?: (turnId: string) => void
  onRefreshTurn?: (turnId: string) => void
  /** Shown after the messages when sends come back with no reply (assistant disabled). */
  repliesUnavailable: boolean
  /** The capabilities notice already says replies are off, so the note at the end is not repeated. */
  repliesNoticeShown?: boolean
  hasEarlier: boolean
  loadingEarlier: boolean
  loadEarlierError: unknown
  onLoadEarlier: () => void
  sending: boolean
  onResend: (clientMessageId: string) => void
  onEdit: (clientMessageId: string) => void
}

interface Snapshot {
  firstKey: string | undefined
  lastKey: string | undefined
  scrollHeight: number
  scrollTop: number
}

/**
 * The scrolling history: stored messages in `sequenceNumber` order, then this session's unconfirmed
 * messages. It opens at the newest message and follows new ones; when earlier messages load above,
 * the view stays on the message the reader was looking at.
 */
export function MessageList({
  messages,
  pending,
  turns = {},
  onRetryTurn = () => {},
  onCancelTurn = () => {},
  onRefreshTurn = () => {},
  repliesUnavailable,
  repliesNoticeShown = false,
  hasEarlier,
  loadingEarlier,
  loadEarlierError,
  onLoadEarlier,
  sending,
  onResend,
  onEdit,
}: MessageListProps) {
  const container = useRef<HTMLDivElement>(null)
  const snapshot = useRef<Snapshot | null>(null)
  const firstKey = messages[0]?.id
  const lastKey = pending.at(-1)?.clientMessageId ?? messages.at(-1)?.id

  useLayoutEffect(() => {
    const element = container.current
    if (!element) return
    const before = snapshot.current
    if (!before) {
      element.scrollTop = element.scrollHeight
    } else if (firstKey !== before.firstKey && lastKey === before.lastKey) {
      // Earlier messages were added above: keep the same content in view.
      element.scrollTop = before.scrollTop + (element.scrollHeight - before.scrollHeight)
    } else if (lastKey !== before.lastKey) {
      element.scrollTop = element.scrollHeight
    }
    snapshot.current = { firstKey, lastKey, scrollHeight: element.scrollHeight, scrollTop: element.scrollTop }
  }, [firstKey, lastKey, pending.length, messages.length])

  function rememberScroll() {
    if (snapshot.current && container.current) snapshot.current.scrollTop = container.current.scrollTop
  }

  const empty = messages.length === 0 && pending.length === 0

  return (
    <div ref={container} onScroll={rememberScroll} className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
        {hasEarlier && (
          <div className="mb-4 flex flex-col items-center gap-2">
            <Button variant="secondary" onClick={onLoadEarlier} disabled={loadingEarlier}>
              {loadingEarlier ? 'Loading…' : 'Load earlier messages'}
            </Button>
            {loadEarlierError != null && (
              <InlineError>Earlier messages could not be loaded. {describeConversationError(loadEarlierError)}</InlineError>
            )}
          </div>
        )}

        {empty ? (
          <p className="py-12 text-center text-sm text-slate-500">No messages yet. Write the first one below.</p>
        ) : (
          <div role="log" aria-label="Messages" aria-relevant="additions">
            <ol className="space-y-4">
              {messages.map((message) => {
                // Only the turn that answers this very message, and only under a user message.
                const tracked = message.role === 'user' ? turns[message.id] : undefined
                const detail =
                  tracked && tracked.turn.userMessageId === message.id ? (
                    <TurnStatusLine
                      tracked={tracked}
                      // The backend retries only the reply to the newest message (409 turn_not_latest
                      // otherwise), and a restored turn can answer an older one. The newest page is
                      // always loaded, so the last stored message is the conversation's newest.
                      canRetry={!repliesUnavailable && messages.at(-1)?.id === message.id}
                      sendInFlight={sending}
                      onRetry={() => onRetryTurn(tracked.turn.id)}
                      onCancel={() => onCancelTurn(tracked.turn.id)}
                      onRefresh={() => onRefreshTurn(tracked.turn.id)}
                    />
                  ) : undefined
                return <MessageBubble key={message.id} message={message} detail={detail} />
              })}
              {pending.map((message) => (
                <PendingMessageBubble
                  key={message.clientMessageId}
                  message={message}
                  busy={sending}
                  onResend={() => onResend(message.clientMessageId)}
                  onEdit={() => onEdit(message.clientMessageId)}
                />
              ))}
            </ol>
          </div>
        )}

        {repliesUnavailable && !repliesNoticeShown && (
          <p className="mt-6 text-center text-xs text-slate-500">
            Your messages are saved. Replies are not available at the moment.
          </p>
        )}
      </div>
    </div>
  )
}
