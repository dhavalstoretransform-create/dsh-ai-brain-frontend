import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '@/services/api-error'
import { createConversation, DEFAULT_CONVERSATION_PAGE_SIZE, listConversations } from '../api'
import type { Conversation } from '../types'

export type ConversationListStatus = 'loading' | 'ready' | 'error'

export interface ConversationListState {
  status: ConversationListStatus
  /** Most recently active first, as the backend orders them; no duplicates. */
  items: Conversation[]
  /** How many conversations the backend has for this user. */
  total: number
  /** The last page loaded. */
  page: number
  error: unknown
  loadingMore: boolean
  loadMoreError: unknown
  creating: boolean
  createError: unknown
}

export interface ConversationList extends ConversationListState {
  hasMore: boolean
  reload: () => void
  loadMore: () => Promise<void>
  /** Creates a conversation; resolves to it, or to null if it failed (see `createError`) or one is already being created. */
  create: () => Promise<Conversation | null>
  /** Drops a conversation from the list (after deleting it, or when it turns out to be gone). */
  remove: (conversationId: string) => void
  clearCreateError: () => void
}

const INITIAL: ConversationListState = {
  status: 'loading',
  items: [],
  total: 0,
  page: 0,
  error: null,
  loadingMore: false,
  loadMoreError: null,
  creating: false,
  createError: null,
}

function isCancelled(error: unknown): boolean {
  return error instanceof ApiError && error.kind === 'cancelled'
}

function merge(existing: Conversation[], incoming: Conversation[]): Conversation[] {
  const seen = new Set(existing.map((conversation) => conversation.id))
  return [...existing, ...incoming.filter((conversation) => !seen.has(conversation.id))]
}

/**
 * The signed-in user's conversations: the first page on mount, more on request, plus create and
 * local removal. Kept in memory only; it goes away with the screen (and on sign-out).
 */
export function useConversationList(pageSize: number = DEFAULT_CONVERSATION_PAGE_SIZE): ConversationList {
  const [state, setState] = useState<ConversationListState>(INITIAL)
  const [reloadToken, setReloadToken] = useState(0)
  const creating = useRef(false)
  const loadingMore = useRef(false)

  useEffect(() => {
    const controller = new AbortController()
    listConversations({ page: 1, pageSize, signal: controller.signal }).then(
      (page) =>
        setState((current) => ({
          ...current,
          status: 'ready',
          items: page.items,
          total: page.total,
          page: 1,
          error: null,
          loadMoreError: null,
        })),
      (error: unknown) => {
        if (!isCancelled(error)) setState((current) => ({ ...current, status: 'error', error }))
      },
    )
    return () => controller.abort()
  }, [pageSize, reloadToken])

  const reload = useCallback(() => {
    setState((current) => ({ ...current, status: 'loading', error: null }))
    setReloadToken((token) => token + 1)
  }, [])

  const loadMore = useCallback(async () => {
    if (loadingMore.current) return
    loadingMore.current = true
    setState((current) => ({ ...current, loadingMore: true, loadMoreError: null }))
    try {
      const next = await listConversations({ page: state.page + 1, pageSize })
      setState((current) => ({
        ...current,
        items: merge(current.items, next.items),
        total: next.total,
        page: next.page,
        loadingMore: false,
      }))
    } catch (error) {
      setState((current) => ({ ...current, loadingMore: false, loadMoreError: error }))
    } finally {
      loadingMore.current = false
    }
  }, [pageSize, state.page])

  const create = useCallback(async () => {
    if (creating.current) return null
    creating.current = true
    setState((current) => ({ ...current, creating: true, createError: null }))
    try {
      const conversation = await createConversation()
      setState((current) => ({
        ...current,
        status: current.status === 'error' ? current.status : 'ready',
        items: [conversation, ...current.items.filter((item) => item.id !== conversation.id)],
        total: current.total + 1,
        creating: false,
      }))
      return conversation
    } catch (error) {
      setState((current) => ({ ...current, creating: false, createError: error }))
      return null
    } finally {
      creating.current = false
    }
  }, [])

  const remove = useCallback((conversationId: string) => {
    const id = conversationId.toLowerCase()
    setState((current) => {
      if (!current.items.some((item) => item.id.toLowerCase() === id)) return current
      return {
        ...current,
        items: current.items.filter((item) => item.id.toLowerCase() !== id),
        total: Math.max(0, current.total - 1),
      }
    })
  }, [])

  const clearCreateError = useCallback(() => setState((current) => ({ ...current, createError: null })), [])

  return {
    ...state,
    hasMore: state.status === 'ready' && state.items.length < state.total,
    reload,
    loadMore,
    create,
    remove,
    clearCreateError,
  }
}
