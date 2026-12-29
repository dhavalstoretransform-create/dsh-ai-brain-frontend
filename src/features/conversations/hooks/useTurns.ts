import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '@/services/api-error'
import { cancelTurn, getLatestTurn, getTurn, retryTurn } from '../api'
import { classifyError, isAssistantDisabled, isOutcomeUnknown, readTurnRef } from '../errors'
import type { Message, Turn, TurnState } from '../types'

export type TurnAction = 'refresh' | 'retry' | 'cancel'

/** A turn this screen knows about, with the action running on it (if any) and its last error. */
export interface TrackedTurn {
  turn: Turn
  busy: TurnAction | null
  /** The last failed action and its error, shown in frontend words; cleared by the next action. */
  error: { action: TurnAction; cause: unknown } | null
}

interface UseTurnsOptions {
  conversationId: string
  /** A turn came back completed with its reply: add the reply to the history. */
  onReply: (message: Message) => void
  /** The backend refused a retry because replies are switched off. */
  onRepliesUnavailable: () => void
  /** The conversation is gone or not visible (404). */
  onGone: () => void
  /**
   * A reply action (check again, retry, cancel) was refused with 403: the user no longer holds the
   * permission. The error is still shown on the turn; this only lets the screen re-check capabilities.
   */
  onForbidden?: () => void
}

/** Restoring the latest turn when the screen opens: running, done, or failed (with its error). */
export type RestoreState = { status: 'idle' | 'loading' | 'done' } | { status: 'error'; error: unknown }

export interface TurnTracker {
  /** Known turns by the id of the user message each answers. A message with no entry has no turn. */
  byMessage: Readonly<Record<string, TrackedTurn>>
  /** Record a turn the backend just returned (a send, a duplicate's details…). */
  track: (turn: Turn) => void
  /** Fetch a turn known only by id (from a 409's details) and record it. */
  load: (turnId: string) => void
  refresh: (turnId: string) => void
  retry: (turnId: string) => void
  cancel: (turnId: string) => void
  /**
   * Reads the conversation's latest turn and records it under the message it answers. Called once
   * when the history is loaded, and again only on request ("Try again"). Never polls.
   */
  restore: () => void
  restoreState: RestoreState
}

const IN_FLIGHT = new Set<Turn['status']>(['pending', 'processing'])

/**
 * The turns of one conversation screen and the owner's actions on them: read, retry, cancel.
 *
 * - **Association.** Turns are stored by `userMessageId`, the message the backend says the turn
 *   answers, so a turn is only ever shown with that message. Messages without a turn (sent while
 *   replies were off) have no entry.
 * - **No duplicate requests.** One action per turn at a time (a ref guard, not only a disabled button).
 * - **No stale overwrites.** Every read or action takes a new generation for its turn; a response is
 *   applied only if no newer read, action or send result for that turn started since. Generations
 *   come from one counter, so a restore (whose turn is unknown until it answers) is applied only if
 *   nothing touched that turn after the restore started.
 * - **Restoration.** `restore()` reads `GET …/turns/latest`. The turn is stored under its own
 *   `userMessageId`, which may be an older message than the newest one; no turn means nothing to show.
 * - **No polling.** Turns are synchronous on the backend; a processing turn is refreshed only on
 *   request, or once after an action whose outcome is unknown or that a 409 says is out of date.
 * - **Never decided locally.** Retry and cancel are offered from the backend's own fields
 *   (`retryable`, `status`); the backend re-checks everything and its answer wins.
 */
export function useTurns({
  conversationId,
  onReply,
  onRepliesUnavailable,
  onGone,
  onForbidden,
}: UseTurnsOptions): TurnTracker {
  const [byMessage, setByMessage] = useState<Record<string, TrackedTurn>>({})
  // Mirrors of state for synchronous checks inside callbacks (guards and lookups).
  const turnsById = useRef(new Map<string, Turn>())
  const active = useRef(new Set<string>())
  const generation = useRef(new Map<string, number>())
  const sequence = useRef(0)
  const restoreToken = useRef(0)
  const controller = useRef<AbortController | null>(null)
  const [restoreState, setRestoreState] = useState<RestoreState>({ status: 'idle' })

  useEffect(() => {
    controller.current = new AbortController()
    return () => controller.current?.abort()
  }, [])

  const nextGeneration = useCallback((turnId: string) => {
    const value = ++sequence.current
    generation.current.set(turnId, value)
    return value
  }, [])

  // Current means: no newer read/action/send for this turn, and the screen is still mounted (a
  // response can land just as the request is aborted; it must not reach a closed conversation).
  const isCurrent = (turnId: string, token: number) =>
    generation.current.get(turnId) === token && controller.current?.signal.aborted === false

  const patch = useCallback((turnId: string, change: Partial<TrackedTurn>) => {
    const turn = change.turn ?? turnsById.current.get(turnId)
    if (!turn) return
    if (change.turn) turnsById.current.set(turnId, change.turn)
    setByMessage((current) => {
      const previous = current[turn.userMessageId]
      const base: TrackedTurn = previous && previous.turn.id === turnId ? previous : { turn, busy: null, error: null }
      return { ...current, [turn.userMessageId]: { ...base, ...change, turn } }
    })
  }, [])

  const apply = useCallback(
    (state: TurnState) => {
      patch(state.turn.id, { turn: state.turn, busy: null })
      if (state.assistantMessage) onReply(state.assistantMessage)
    },
    [onReply, patch],
  )

  const track = useCallback(
    (turn: Turn) => {
      nextGeneration(turn.id) // newer than anything in flight for this turn
      patch(turn.id, { turn, busy: null, error: null })
    },
    [nextGeneration, patch],
  )

  /** Read a turn and record it; `quiet` keeps the current error (a follow-up read after an action). */
  const read = useCallback(
    async (turnId: string, { quiet = false }: { quiet?: boolean } = {}) => {
      const token = nextGeneration(turnId)
      if (!quiet) patch(turnId, { busy: 'refresh', error: null })
      try {
        const state = await getTurn(conversationId, turnId, controller.current?.signal)
        if (isCurrent(turnId, token)) apply(state)
      } catch (error) {
        if (!isCurrent(turnId, token) || (error instanceof ApiError && error.kind === 'cancelled')) return
        if (classifyError(error) === 'not_found') return onGone()
        patch(turnId, quiet ? { busy: null } : { busy: null, error: { action: 'refresh', cause: error } })
        if (classifyError(error) === 'forbidden') onForbidden?.()
      }
    },
    [apply, conversationId, nextGeneration, onForbidden, onGone, patch],
  )

  const refresh = useCallback(
    (turnId: string) => {
      if (active.current.has(turnId) || !turnsById.current.has(turnId)) return
      active.current.add(turnId)
      void read(turnId).finally(() => active.current.delete(turnId))
    },
    [read],
  )

  const load = useCallback(
    (turnId: string) => {
      if (active.current.has(turnId)) return
      active.current.add(turnId)
      const token = nextGeneration(turnId)
      void getTurn(conversationId, turnId, controller.current?.signal)
        .then((state) => {
          if (isCurrent(turnId, token)) apply(state)
        })
        .catch((error: unknown) => {
          if (isCurrent(turnId, token) && classifyError(error) === 'not_found') onGone()
          // Otherwise nothing to show: the turn was only a hint from a conflict.
        })
        .finally(() => active.current.delete(turnId))
    },
    [apply, conversationId, nextGeneration, onGone],
  )

  /** Shared ending for retry and cancel failures. */
  const settleFailure = useCallback(
    async (action: TurnAction, turnId: string, token: number, error: unknown) => {
      if (!isCurrent(turnId, token) || (error instanceof ApiError && error.kind === 'cancelled')) return
      if (classifyError(error) === 'not_found') return onGone()
      patch(turnId, { busy: null, error: { action, cause: error } })
      if (classifyError(error) === 'forbidden') onForbidden?.()
      if (action === 'retry' && isAssistantDisabled(error)) onRepliesUnavailable()
      const stale = error instanceof ApiError && error.status === 409
      if (isOutcomeUnknown(error) || stale) {
        // The action may have happened, or the turn changed meanwhile: read it once, never re-send.
        await read(turnId, { quiet: true })
        const other = readTurnRef(error)
        if (other && other.turnId !== turnId) load(other.turnId)
      }
    },
    [load, onForbidden, onGone, onRepliesUnavailable, patch, read],
  )

  const retry = useCallback(
    (turnId: string) => {
      const turn = turnsById.current.get(turnId)
      if (!turn || !turn.retryable || active.current.has(turnId)) return
      active.current.add(turnId)
      const token = nextGeneration(turnId)
      patch(turnId, { busy: 'retry', error: null })
      void retryTurn(conversationId, { id: turn.id, attemptCount: turn.attemptCount }, controller.current?.signal)
        .then((state) => {
          if (isCurrent(turnId, token)) apply(state)
        })
        .catch((error: unknown) => settleFailure('retry', turnId, token, error))
        .finally(() => active.current.delete(turnId))
    },
    [apply, conversationId, nextGeneration, patch, settleFailure],
  )

  const cancel = useCallback(
    (turnId: string) => {
      const turn = turnsById.current.get(turnId)
      if (!turn || !IN_FLIGHT.has(turn.status) || active.current.has(turnId)) return
      active.current.add(turnId)
      const token = nextGeneration(turnId)
      patch(turnId, { busy: 'cancel', error: null })
      void cancelTurn(conversationId, turnId, controller.current?.signal)
        .then((state) => {
          if (isCurrent(turnId, token)) apply(state)
        })
        .catch((error: unknown) => settleFailure('cancel', turnId, token, error))
        .finally(() => active.current.delete(turnId))
    },
    [apply, conversationId, nextGeneration, patch, settleFailure],
  )

  const restore = useCallback(() => {
    const token = ++sequence.current
    restoreToken.current = token
    setRestoreState({ status: 'loading' })
    const live = () => restoreToken.current === token && controller.current?.signal.aborted === false
    void getLatestTurn(conversationId, controller.current?.signal)
      .then((state) => {
        if (!live()) return
        setRestoreState({ status: 'done' })
        if (!state) return // no message has a turn: nothing to restore
        const turnId = state.turn.id
        // A send, read or action on this turn after the restore started knows better.
        if ((generation.current.get(turnId) ?? 0) > token) return
        nextGeneration(turnId)
        patch(turnId, { turn: state.turn, busy: null, error: null })
        if (state.assistantMessage) onReply(state.assistantMessage)
      })
      .catch((error: unknown) => {
        if (!live() || (error instanceof ApiError && error.kind === 'cancelled')) return
        if (classifyError(error) === 'not_found') {
          setRestoreState({ status: 'done' })
          return onGone()
        }
        setRestoreState({ status: 'error', error })
      })
  }, [conversationId, nextGeneration, onGone, onReply, patch])

  return { byMessage, track, load, refresh, retry, cancel, restore, restoreState }
}
