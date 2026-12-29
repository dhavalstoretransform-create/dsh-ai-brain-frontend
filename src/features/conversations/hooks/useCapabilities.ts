import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '@/features/authentication/auth-context'
import { ApiError } from '@/services/api-error'
import { FALLBACK_MESSAGE_MAX_CHARS, getCapabilities } from '../api'
import { classifyError } from '../errors'
import type { ConversationCapabilities } from '../types'

/** What the screen may say about replies. `unknown` is never read as "available". */
export type RepliesAvailability = 'unknown' | 'unavailable' | 'available'

export interface CapabilitiesView {
  /** The backend's answer, or null until one arrives (or if none could be loaded). */
  capabilities: ConversationCapabilities | null
  loading: boolean
  /**
   * The last failure, kept only while no answer is known. A failed refresh keeps the old answer,
   * except on 401 or 403, which drop it.
   */
  error: unknown
  availability: RepliesAvailability
  /** The limit the composer applies: the backend's, or `FALLBACK_MESSAGE_MAX_CHARS` while unknown. */
  maxChars: number
  /** Asks again, unless a request is already running. For "Try again" and when the backend's answers suggest a change. */
  refresh: () => void
}

interface State {
  capabilities: ConversationCapabilities | null
  loading: boolean
  error: unknown
}

const INITIAL: State = { capabilities: null, loading: true, error: null }

/**
 * The backend's conversation capabilities, for the whole conversations area: mounted once in the
 * conversations layout, so opening, switching and returning to conversations reuse one answer
 * instead of asking each time. It asks again when the signed-in user changes (a session
 * re-established as someone else), when the area is entered again (after signing in again, for
 * example), and on `refresh()`. There is no polling and no cache beyond this hook's state.
 *
 * Capabilities describe the product, not the user: they grant nothing. Every call is still
 * authorized by the backend, and a send's result and a turn's status outrank them.
 */
export function useCapabilities(): CapabilitiesView {
  const { state: auth } = useAuth()
  const userId = auth.status === 'authenticated' ? auth.user.id : null
  const [state, setState] = useState<State>(INITIAL)
  const [loadedFor, setLoadedFor] = useState(userId)
  // Another user starts from nothing, during render, so one user's answer is never shown to another.
  if (loadedFor !== userId) {
    setLoadedFor(userId)
    setState(INITIAL)
  }
  const controller = useRef<AbortController | null>(null)
  const token = useRef(0)

  /** Sends the request; the caller has already marked the state as loading. */
  const load = useCallback(() => {
    controller.current?.abort()
    const current = new AbortController()
    controller.current = current
    const mine = ++token.current
    getCapabilities(current.signal).then(
      (capabilities) => {
        if (mine === token.current) setState({ capabilities, loading: false, error: null })
      },
      (error: unknown) => {
        if (mine !== token.current || (error instanceof ApiError && error.kind === 'cancelled')) return
        // 401 and 403 mean the answer no longer applies to this user: drop it, so the screen never
        // keeps saying messaging is available. Other failures (network, server, invalid answer)
        // say nothing about the user, so a known answer outlives them; with none, the failure shows.
        const revoked = ['forbidden', 'session'].includes(classifyError(error))
        setState((previous) =>
          revoked || !previous.capabilities
            ? { capabilities: null, loading: false, error }
            : { capabilities: previous.capabilities, loading: false, error: null },
        )
      },
    )
  }, [])

  // On mount and whenever the signed-in user changes (state is then INITIAL, already loading).
  useEffect(() => {
    if (userId === null) return
    load()
    return () => {
      token.current += 1
      controller.current?.abort()
    }
  }, [userId, load])

  const refresh = useCallback(() => {
    if (state.loading) return
    setState((previous) => ({ ...previous, loading: true }))
    load()
  }, [load, state.loading])

  const { capabilities } = state
  return {
    ...state,
    availability: capabilities === null ? 'unknown' : capabilities.assistantReplies ? 'available' : 'unavailable',
    maxChars: capabilities?.messageMaxChars ?? FALLBACK_MESSAGE_MAX_CHARS,
    refresh,
  }
}
