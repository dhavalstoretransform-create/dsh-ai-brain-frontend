import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '@/services/api-error'
import { DEFAULT_MESSAGE_PAGE_SIZE, getConversation, isUuid, lastMessagePage, listMessages } from '../api'
import type { Conversation, Message } from '../types'

export interface ConversationState {
  status: 'loading' | 'ready' | 'error'
  conversation: Conversation | null
  /** Ordered by `sequenceNumber`, no duplicates. */
  messages: Message[]
  /** The lowest history page loaded; earlier pages exist while it is above 1. */
  lowestPage: number
  error: unknown
  loadingEarlier: boolean
  loadEarlierError: unknown
}

export interface ConversationView extends ConversationState {
  hasEarlier: boolean
  loadEarlier: () => Promise<void>
  reload: () => void
  /** Adds messages the backend just stored (a send's response), keeping order and the counters. */
  addMessages: (messages: Message[]) => void
  /**
   * Re-reads the conversation and its newest page and merges it in, without a loading state. Used
   * when a resend turns out to be stored already (409 `duplicate_message`). Rejects on failure.
   */
  refreshLatest: () => Promise<void>
}

const INITIAL: ConversationState = {
  status: 'loading',
  conversation: null,
  messages: [],
  lowestPage: 1,
  error: null,
  loadingEarlier: false,
  loadEarlierError: null,
}

/** An id that is not a UUID: no request is sent, and the UI shows it like 404. */
const INVALID_ID: ConversationState = {
  ...INITIAL,
  status: 'error',
  error: new ApiError({ kind: 'unknown', code: 'invalid_id', message: 'This link is not valid.' }),
}

function isCancelled(error: unknown): boolean {
  return error instanceof ApiError && error.kind === 'cancelled'
}

/** Messages from both lists, each once, oldest first. Pages can overlap when messages arrive meanwhile. */
function mergeMessages(a: Message[], b: Message[]): Message[] {
  const byId = new Map<string, Message>()
  for (const message of [...a, ...b]) byId.set(message.id, message)
  return [...byId.values()].sort((x, y) => x.sequenceNumber - y.sequenceNumber)
}

/**
 * One conversation and its newest page of history. An id that is not a UUID fails at once with
 * `invalid_id` and sends no request. History comes oldest first, so the newest page is
 * `lastMessagePage(messageCount)` and "earlier" means lower page numbers.
 *
 * There is no endpoint for a conversation's turns, so a reply that failed or is still in progress
 * before this screen opened cannot be shown here (see the Step 1 audit, Q2).
 */
export function useConversation(
  conversationId: string,
  pageSize: number = DEFAULT_MESSAGE_PAGE_SIZE,
): ConversationView {
  const [state, setState] = useState<ConversationState>(INITIAL)
  const [reloadToken, setReloadToken] = useState(0)
  const [loadedFor, setLoadedFor] = useState({ conversationId, reloadToken })
  const loadingEarlier = useRef(false)

  // A different conversation (or a reload) starts from a clean loading state, during render, so
  // the previous conversation's content is never shown under the new address.
  if (loadedFor.conversationId !== conversationId || loadedFor.reloadToken !== reloadToken) {
    setLoadedFor({ conversationId, reloadToken })
    setState(INITIAL)
  }

  const validId = isUuid(conversationId)

  useEffect(() => {
    if (!validId) return
    const controller = new AbortController()
    const { signal } = controller
    ;(async () => {
      try {
        const conversation = await getConversation(conversationId, signal)
        const page = lastMessagePage(conversation.messageCount, pageSize)
        const history =
          conversation.messageCount === 0 ? null : await listMessages(conversationId, { page, pageSize, signal })
        setState({
          ...INITIAL,
          status: 'ready',
          conversation,
          messages: history ? mergeMessages([], history.items) : [],
          lowestPage: page,
        })
      } catch (error) {
        if (!isCancelled(error)) setState({ ...INITIAL, status: 'error', error })
      }
    })()
    return () => controller.abort()
  }, [conversationId, pageSize, reloadToken, validId])

  const loadEarlier = useCallback(async () => {
    if (loadingEarlier.current || state.lowestPage <= 1) return
    loadingEarlier.current = true
    const page = state.lowestPage - 1
    setState((current) => ({ ...current, loadingEarlier: true, loadEarlierError: null }))
    try {
      const history = await listMessages(conversationId, { page, pageSize })
      setState((current) =>
        current.conversation?.id.toLowerCase() !== conversationId.toLowerCase()
          ? current
          : {
              ...current,
              messages: mergeMessages(history.items, current.messages),
              lowestPage: page,
              loadingEarlier: false,
            },
      )
    } catch (error) {
      setState((current) => ({ ...current, loadingEarlier: false, loadEarlierError: error }))
    } finally {
      loadingEarlier.current = false
    }
  }, [conversationId, pageSize, state.lowestPage])

  const reload = useCallback(() => setReloadToken((token) => token + 1), [])

  const addMessages = useCallback((added: Message[]) => {
    if (added.length === 0) return
    setState((current) => {
      if (!current.conversation) return current
      const messages = mergeMessages(current.messages, added)
      const newest = added.reduce((latest, message) => (message.createdAt > latest ? message.createdAt : latest), '')
      const highest = messages.at(-1)?.sequenceNumber ?? 0
      return {
        ...current,
        messages,
        conversation: {
          ...current.conversation,
          messageCount: Math.max(current.conversation.messageCount, highest),
          lastMessageAt: newest || current.conversation.lastMessageAt,
        },
      }
    })
  }, [])

  const refreshLatest = useCallback(async () => {
    const conversation = await getConversation(conversationId)
    const page = lastMessagePage(conversation.messageCount, pageSize)
    const history = conversation.messageCount === 0 ? null : await listMessages(conversationId, { page, pageSize })
    setState((current) => {
      if (current.conversation?.id.toLowerCase() !== conversationId.toLowerCase()) return current
      const loadedUpTo = lastMessagePage(current.conversation.messageCount, pageSize)
      // Older pages never move (history is oldest first). If the newest page is not next to what is
      // loaded, the messages in between are unknown, so start again from the newest page.
      const contiguous = page <= loadedUpTo + 1
      return {
        ...current,
        conversation,
        messages: contiguous ? mergeMessages(current.messages, history?.items ?? []) : (history?.items ?? []),
        lowestPage: contiguous ? Math.min(current.lowestPage, page) : page,
      }
    })
  }, [conversationId, pageSize])

  const actions = { loadEarlier, reload, addMessages, refreshLatest }
  if (!validId) return { ...INVALID_ID, hasEarlier: false, ...actions }
  return { ...state, hasEarlier: state.status === 'ready' && state.lowestPage > 1, ...actions }
}
