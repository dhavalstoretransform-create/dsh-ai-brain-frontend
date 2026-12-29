import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '@/services/api-error'
import { newClientMessageId, sendMessage } from '../api'
import {
  type DuplicateRef,
  type TurnRef,
  classifyError,
  classifySendFailure,
  readDuplicate,
  readTurnRef,
} from '../errors'
import type { Message, SendMessageResult } from '../types'

/**
 * One message the user submitted that the backend has not (yet) confirmed storing.
 *
 * - `sending`: the request is in flight.
 * - `unknown`: the backend may have stored it (network failure, timeout, any 5xx, an unreadable
 *   answer: see `classifySendFailure`). It can only be sent again with the **same**
 *   `clientMessageId`, which the backend stores once; it is never offered for editing.
 * - `failed`: the backend answered that it did not store it (rate limit, validation, size, 409
 *   `turn_in_progress` or `conflict`, 401, 403). It can be sent again, or put back in the composer
 *   to edit (a new submission with a new id).
 *
 * Once the backend confirms the message, it leaves this list and appears as a stored message.
 */
export interface PendingMessage {
  clientMessageId: string
  content: string
  status: 'sending' | 'unknown' | 'failed'
  error: unknown
}

interface UseMessageSenderOptions {
  conversationId: string
  /** The backend stored the message (and maybe a reply): add them to the history. */
  onStored: (result: SendMessageResult) => void
  /**
   * A resend was already stored (409 `duplicate_message`): reload the newest messages. `duplicate`
   * names what is stored (message, reply, turn) when the backend said so.
   */
  onAlreadyStored: (duplicate: DuplicateRef | null) => Promise<void>
  /**
   * The message was refused because a turn is in flight (409 `turn_in_progress`, nothing stored).
   * `turn` names it when the backend said which; it may answer a message sent from another tab.
   */
  onTurnInProgress?: (turn: TurnRef | null) => void
  /** The conversation is gone or not visible (404). */
  onGone: () => void
  /**
   * The backend refused the send with 403: the user no longer holds the permission. The message
   * stays as not sent; this only lets the screen re-check what it shows (capabilities).
   */
  onForbidden?: () => void
}

export interface MessageSender {
  /** Not yet confirmed, oldest first. */
  pending: PendingMessage[]
  /** True while any request is in flight. */
  sending: boolean
  /** Submits new text as a new message with a new client id. Ignored while another send runs. */
  send: (content: string) => void
  /** Sends a pending message again with its original client id. */
  resend: (clientMessageId: string) => void
  /** Removes a failed message and returns its text for editing (only for `failed`, never `unknown`). */
  takeBack: (clientMessageId: string) => string | null
}

/**
 * Sending messages with at-most-once storage. One client id per logical message, created when the
 * user submits and reused for every resend of it, so a resend after an unknown outcome can never
 * store a second copy. Nothing is retried automatically.
 */
export function useMessageSender({
  conversationId,
  onStored,
  onAlreadyStored,
  onTurnInProgress,
  onGone,
  onForbidden,
}: UseMessageSenderOptions): MessageSender {
  const [pending, setPending] = useState<PendingMessage[]>([])
  const inFlight = useRef(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const update = useCallback((clientMessageId: string, change: Partial<PendingMessage> | null) => {
    setPending((current) =>
      change === null
        ? current.filter((item) => item.clientMessageId !== clientMessageId)
        : current.map((item) => (item.clientMessageId === clientMessageId ? { ...item, ...change } : item)),
    )
  }, [])

  const submit = useCallback(
    async (message: { clientMessageId: string; content: string }) => {
      if (inFlight.current) return
      inFlight.current = true
      try {
        const result = await sendMessage(conversationId, message)
        if (!mounted.current) return
        update(message.clientMessageId, null)
        onStored(result)
      } catch (error) {
        if (!mounted.current) return
        if (error instanceof ApiError && error.kind === 'cancelled') return
        const outcome = classifySendFailure(error)
        if (outcome === 'stored') {
          // Stored by an earlier attempt whose answer was lost: show the stored copy instead.
          try {
            await onAlreadyStored(readDuplicate(error))
            if (mounted.current) update(message.clientMessageId, null)
          } catch (refreshError) {
            if (mounted.current) update(message.clientMessageId, { status: 'unknown', error: refreshError })
          }
        } else if (outcome === 'not_stored' && classifyError(error) === 'not_found') {
          onGone()
        } else if (outcome === 'not_stored') {
          update(message.clientMessageId, { status: 'failed', error })
          // Not stored: the message stays here to send again or edit; the blocking turn is shown.
          if (error instanceof ApiError && error.code === 'turn_in_progress') onTurnInProgress?.(readTurnRef(error))
          if (classifyError(error) === 'forbidden') onForbidden?.()
        } else {
          // Maybe stored (network failure, timeout, 5xx, unreadable answer): keep the message and its
          // id for an explicit "Send again" only, which the backend stores at most once.
          update(message.clientMessageId, { status: 'unknown', error })
        }
      } finally {
        inFlight.current = false
      }
    },
    [conversationId, onAlreadyStored, onForbidden, onGone, onStored, onTurnInProgress, update],
  )

  const send = useCallback(
    (content: string) => {
      if (inFlight.current) return
      const message = { clientMessageId: newClientMessageId(), content }
      setPending((current) => [...current, { ...message, status: 'sending', error: null }])
      void submit(message)
    },
    [submit],
  )

  const resend = useCallback(
    (clientMessageId: string) => {
      if (inFlight.current) return
      const item = pending.find((candidate) => candidate.clientMessageId === clientMessageId)
      if (!item || item.status === 'sending') return
      update(clientMessageId, { status: 'sending', error: null })
      void submit({ clientMessageId, content: item.content })
    },
    [pending, submit, update],
  )

  const takeBack = useCallback(
    (clientMessageId: string) => {
      const item = pending.find((candidate) => candidate.clientMessageId === clientMessageId)
      if (!item || item.status !== 'failed') return null
      update(clientMessageId, null)
      return item.content
    },
    [pending, update],
  )

  return { pending, sending: pending.some((item) => item.status === 'sending'), send, resend, takeBack }
}

/** Messages a send stored, in order: the user's, then the reply when there is one. */
export function storedMessages(result: SendMessageResult): Message[] {
  return result.assistantMessage ? [result.userMessage, result.assistantMessage] : [result.userMessage]
}
