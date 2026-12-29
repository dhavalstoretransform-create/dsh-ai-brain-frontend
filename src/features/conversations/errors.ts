/**
 * Reading conversation errors. Every text here is written by the frontend: the backend's `message`
 * is never shown (docs/DEVELOPMENT_GUIDELINES.md, guideline 8), and raw codes never reach the user.
 */
import { ApiError } from '@/services/api-error'
import { TURN_STATUSES, type Turn, type TurnStatus } from './types'

/** The turn a 409 names (`turn_in_progress`, `turn_state_changed`, `turn_not_retryable`, …). */
export interface TurnRef {
  turnId: string
  status: TurnStatus
  attemptCount: number
}

/** What a 409 `duplicate_message` says was already stored for this `client_message_id`. */
export interface DuplicateRef {
  messageId: string
  assistantMessageId: string | null
  turnId: string | null
  turnStatus: TurnStatus | null
}

function isTurnStatus(value: unknown): value is TurnStatus {
  return typeof value === 'string' && (TURN_STATUSES as readonly string[]).includes(value)
}

function optionalString(value: unknown): string | null | undefined {
  if (value === null) return null
  return typeof value === 'string' ? value : undefined
}

/**
 * The turn named by a conversation 409, or null. `turn_in_progress` raised by the database's
 * uniqueness check carries no details, so null is a normal answer: fall back to refetching.
 */
export function readTurnRef(error: unknown): TurnRef | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null
  for (const detail of error.details) {
    const { turn_id: turnId, status, attempt_count: attemptCount } = detail
    if (typeof turnId === 'string' && isTurnStatus(status) && Number.isInteger(attemptCount)) {
      return { turnId, status, attemptCount: attemptCount as number }
    }
  }
  return null
}

/** What a 409 `duplicate_message` names, or null for any other error or an unexpected body. */
export function readDuplicate(error: unknown): DuplicateRef | null {
  if (!(error instanceof ApiError) || error.code !== 'duplicate_message') return null
  for (const detail of error.details) {
    const messageId = detail.message_id
    const assistantMessageId = optionalString(detail.assistant_message_id)
    const turnId = optionalString(detail.turn_id)
    const turnStatus = detail.turn_status
    if (
      typeof messageId === 'string' &&
      assistantMessageId !== undefined &&
      turnId !== undefined &&
      (turnStatus === null || isTurnStatus(turnStatus))
    ) {
      return { messageId, assistantMessageId, turnId, turnStatus }
    }
  }
  return null
}

/**
 * True when a send or retry may have reached the backend even though no answer came back (network
 * failure or timeout). Its outcome is unknown, not failed: send the same message again with the
 * same `clientMessageId`, and the backend either stores it or answers `duplicate_message`.
 */
export function isOutcomeUnknown(error: unknown): boolean {
  return error instanceof ApiError && (error.kind === 'network' || error.kind === 'timeout')
}

/**
 * What a failed send says about the message, for `POST …/messages` only.
 *
 * - `stored`: 409 `duplicate_message`. An earlier attempt with this `clientMessageId` was stored.
 * - `not_stored`: the backend refused before storing anything. Only answers the backend gives
 *   before it commits the message: 401, 403 and 404 (checked before the route runs or before
 *   any write), 413 (body refused before the route), 422 (validation, including the length limit),
 *   429 (rate limit, checked before any lock), 409 `turn_in_progress` (documented: nothing stored)
 *   and 409 `conflict` (the commit failed and was rolled back). An invalid id is refused locally.
 * - `unknown`: anything else. The message may have been stored: network failures and timeouts, every
 *   5xx (with replies on, the backend stores the message before preparing the reply, so a later
 *   `500 turn_failed` means it **was** stored; a 503 can come from a database lost mid-commit; a
 *   gateway 502 or 504 says nothing about the backend), any other 4xx or 409 code, and a response
 *   that could not be read. Such a message may only be sent again with the same `clientMessageId`.
 */
export type SendFailureOutcome = 'stored' | 'not_stored' | 'unknown'

const NOT_STORED_STATUSES = new Set([401, 403, 404, 413, 422, 429])
const NOT_STORED_CONFLICTS = new Set(['turn_in_progress', 'conflict'])

export function classifySendFailure(error: unknown): SendFailureOutcome {
  if (!(error instanceof ApiError)) return 'unknown'
  if (error.code === 'duplicate_message') return 'stored'
  if (error.code === 'invalid_id') return 'not_stored' // refused before any request
  if (error.kind !== 'http' || error.status === undefined) return 'unknown'
  if (NOT_STORED_STATUSES.has(error.status)) return 'not_stored'
  if (error.status === 409 && NOT_STORED_CONFLICTS.has(error.code)) return 'not_stored'
  return 'unknown'
}

/**
 * Whether the backend says sending again later can succeed (`details: [{ retryable }]`, given with the
 * 429 usage refusals). Undefined when it does not say: the caller keeps its usual behaviour.
 */
export function readRetryable(error: unknown): boolean | undefined {
  if (!(error instanceof ApiError)) return undefined
  for (const detail of error.details) {
    if (typeof detail.retryable === 'boolean') return detail.retryable
  }
  return undefined
}

/** True when the backend refused because the assistant is turned off (only retry says so). */
export function isAssistantDisabled(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'assistant_disabled'
}

const CODE_TEXT: Record<string, string> = {
  invalid_id: 'This conversation was not found. It may have been deleted or have expired.',
  not_found: 'This conversation was not found. It may have been deleted or have expired.',
  not_authenticated: 'Your session has ended. Please sign in again.',
  permission_denied: 'Your account cannot use conversations.',
  duplicate_message: 'This message was already sent.',
  turn_in_progress: 'A reply to an earlier message is still being prepared.',
  turn_state_changed: 'This reply changed in the meantime. Refresh to see where it stands.',
  turn_not_retryable: 'This reply cannot be retried.',
  turn_attempts_exhausted: 'This reply has been tried as many times as allowed.',
  turn_not_latest: 'Only the reply to the latest message can be retried.',
  assistant_disabled: 'Replies are not available at the moment.',
  conflict: 'The message could not be saved. Please try again.',
  usage_limit_reached: 'You have reached your usage limit for now, so this message was not sent.',
}

/** A wait in words: seconds under a minute, else minutes under an hour, else hours (rounded up). */
function waitText(seconds: number): string {
  if (seconds < 60) return seconds === 1 ? '1 second' : `${seconds} seconds`
  if (seconds < 3600) {
    const minutes = Math.ceil(seconds / 60)
    return minutes === 1 ? '1 minute' : `${minutes} minutes`
  }
  const hours = Math.ceil(seconds / 3600)
  return hours === 1 ? '1 hour' : `${hours} hours`
}

function capacityText(retryAfterSeconds: number | undefined): string {
  const lead = 'The assistant is busy right now, so this message was not sent.'
  return retryAfterSeconds === undefined
    ? `${lead} Please try again later.`
    : `${lead} Please try again in ${waitText(retryAfterSeconds)}.`
}

function rateLimitText(retryAfterSeconds: number | undefined): string {
  if (retryAfterSeconds === undefined) return 'You are sending messages too quickly. Please wait a minute and try again.'
  const wait = retryAfterSeconds === 1 ? '1 second' : `${retryAfterSeconds} seconds`
  return `You are sending messages too quickly. Please wait ${wait} and try again.`
}

/** A frontend-written sentence for any error from the conversation API. */
export function describeConversationError(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Something went wrong. Please try again.'
  // Network and timeout messages are written by toApiError, not by the backend.
  if (error.kind === 'network' || error.kind === 'timeout') return error.message
  if (error.kind === 'cancelled') return 'The request was cancelled.'
  // The usage refusals are 429s too, but not about sending too quickly.
  if (error.code === 'usage_limit_reached') return CODE_TEXT.usage_limit_reached!
  if (error.code === 'provider_capacity_reached') return capacityText(error.retryAfterSeconds)
  if (error.code === 'rate_limited' || error.status === 429) return rateLimitText(error.retryAfterSeconds)
  if (error.code === 'validation_error' || error.status === 422) {
    return error.fieldErrors.some((detail) => detail.field.endsWith('content'))
      ? 'This message cannot be sent. Check its length and try again.'
      : 'The request was not valid. Please check it and try again.'
  }
  const text = CODE_TEXT[error.code]
  if (text) return text
  if (error.status === 404) return CODE_TEXT.not_found!
  if (error.status !== undefined && error.status >= 500) {
    return 'The service is temporarily unavailable. Please try again shortly.'
  }
  return 'Something went wrong. Please try again.'
}

/**
 * A frontend-written sentence for a turn that ended without a reply, or null when there is nothing
 * to explain (completed, or still pending or processing).
 */
export function describeTurnOutcome(turn: Pick<Turn, 'status' | 'errorCode'>): string | null {
  if (turn.status === 'cancelled') return 'The reply was cancelled.'
  if (turn.status !== 'failed') return null
  switch (turn.errorCode) {
    case 'provider_timeout':
      return 'The reply took too long to prepare.'
    case 'conversation_advanced':
      return 'A newer message was sent, so this reply was skipped.'
    case 'conversation_expired':
      return 'This conversation has expired.'
    case 'owner_unauthorized':
      return 'Your account cannot receive replies at the moment.'
    case 'usage_limit_reached':
      return 'You have reached your usage limit for now, so no reply was prepared.'
    case 'provider_capacity_reached':
      return 'The assistant was busy, so no reply was prepared.'
    default:
      return 'The reply could not be prepared.'
  }
}

export type ErrorKind = 'not_found' | 'session' | 'forbidden' | 'connection' | 'other'

/**
 * Which state a conversation error calls for. A 404 and an invalid id look the same on purpose: a
 * deleted, expired, unknown or other user's conversation must be indistinguishable.
 */
export function classifyError(error: unknown): ErrorKind {
  if (!(error instanceof ApiError)) return 'other'
  if (error.code === 'invalid_id' || error.status === 404) return 'not_found'
  if (error.status === 401) return 'session'
  if (error.status === 403) return 'forbidden'
  if (error.kind === 'network' || error.kind === 'timeout') return 'connection'
  return 'other'
}

/**
 * A frontend-written sentence for a failed turn action (read, retry or cancel). After a 409 or an
 * unknown outcome the turn is read again and its current state shown, so the text says so instead
 * of asking the user to refresh.
 */
export function describeTurnActionError(action: 'refresh' | 'retry' | 'cancel', error: unknown): string {
  if (error instanceof ApiError) {
    if (error.kind === 'network' || error.kind === 'timeout') {
      if (action === 'retry') return 'We could not confirm the retry. The reply’s current state is shown.'
      if (action === 'cancel') return 'We could not confirm the cancellation. The reply’s current state is shown.'
      return 'The reply’s state could not be loaded. Check your connection and try again.'
    }
    if (error.code === 'turn_state_changed') {
      return action === 'cancel'
        ? 'The reply finished before it could be cancelled.'
        : 'This reply changed in the meantime. Its current state is shown.'
    }
    if (error.code === 'turn_in_progress') {
      return 'Another reply is still being prepared. Wait for it to finish, or cancel it first.'
    }
  }
  return describeConversationError(error)
}

/**
 * The user-facing state of a turn under its message, or null when there is nothing to say
 * (completed: the reply itself is shown).
 */
export function describeTurnStatus(turn: Pick<Turn, 'status' | 'errorCode'>): string | null {
  switch (turn.status) {
    case 'pending':
      return 'Waiting for the reply to start.'
    case 'processing':
      return 'Preparing a reply…'
    case 'completed':
      return null
    case 'cancelled':
      return 'The reply was cancelled. Nothing will be added for this message.'
    case 'failed':
      return describeTurnOutcome(turn)
  }
}

/**
 * A frontend-written sentence for a failed restore of the latest turn (`GET …/turns/latest`). The
 * messages are still shown; only the reply's state is missing. 404 never reaches here: it means the
 * conversation is gone and is handled as such. A missing turn is not an error at all.
 */
export function describeRestoreError(error: unknown): string {
  const lead = 'The status of the latest reply could not be loaded.'
  if (error instanceof ApiError) {
    if (error.status === 429 || error.code === 'rate_limited') {
      const wait = error.retryAfterSeconds === undefined ? 'a minute' : error.retryAfterSeconds === 1 ? '1 second' : `${error.retryAfterSeconds} seconds`
      return `${lead} Too many requests: please wait ${wait} and try again.`
    }
  }
  switch (classifyError(error)) {
    case 'session':
      return 'Your session has ended. Please sign in again.'
    case 'forbidden':
      return 'Your account cannot use conversations.'
    case 'connection':
      return `${lead} Check your connection and try again.`
    default:
      return `${lead} Please try again.`
  }
}

/**
 * A frontend-written sentence for capabilities that could not be loaded. Whether replies are on is
 * then unknown, which is never shown as "available"; messages can still be sent.
 */
export function describeCapabilitiesError(error: unknown): string {
  switch (classifyError(error)) {
    case 'session':
      return 'Your session has ended. Please sign in again.'
    case 'forbidden':
      return 'Your account cannot use conversations.'
    case 'connection':
      return 'We could not check whether assistant replies are available. Check your connection. You can still send messages.'
    default:
      return 'We could not check whether assistant replies are available. You can still send messages.'
  }
}
