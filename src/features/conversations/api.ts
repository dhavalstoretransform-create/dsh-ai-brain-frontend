/**
 * The conversation API (`/api/v1/conversations`, backend branch `phase-1.2-conversation-intelligence`).
 *
 * Every call needs the `conversations.use` permission and acts only on the caller's own
 * conversations: another user's conversation, an expired one and an unknown id all answer 404.
 * Calls go through `apiClient`, so they carry the bearer token and refresh it once on a 401.
 * Failures arrive as `ApiError`; `errors.ts` reads them.
 */
import { apiClient } from '@/services/api-client'
import { ApiError } from '@/services/api-error'
import type {
  Conversation,
  ConversationCapabilities,
  Message,
  Page,
  SendMessageResult,
  Turn,
  TurnState,
  TurnStatus,
} from './types'

/** Backend page-size limit for both lists. */
export const MAX_PAGE_SIZE = 100
export const DEFAULT_CONVERSATION_PAGE_SIZE = 20
export const DEFAULT_MESSAGE_PAGE_SIZE = 50
/**
 * The message limit used only while the backend's own (`getCapabilities().messageMaxChars`) is not
 * known: before capabilities answer, or if they could not be loaded. It is the backend's default.
 * Once capabilities are known their limit is used instead, whatever it is. Either way the backend
 * enforces its setting: a longer message is refused with 422 `validation_error`.
 */
export const FALLBACK_MESSAGE_MAX_CHARS = 4000
export const TITLE_MAX_CHARS = 200
/**
 * Sending a message and retrying a turn wait for the reply while the assistant is enabled: up to
 * the backend's turn deadline (60 s by default) plus loading and storing. The client's usual 15 s
 * would report a slow success as a timeout, so these two calls wait longer.
 */
export const TURN_REQUEST_TIMEOUT_MS = 90_000

// --- Wire shapes (snake_case, as the backend sends them) ---------------------------------------

interface ConversationWire {
  id: string
  title: string | null
  status: string
  message_count: number
  created_at: string
  updated_at: string
  last_message_at: string | null
  expires_at: string
}

interface MessageWire {
  id: string
  conversation_id: string
  sequence_number: number
  role: 'user' | 'assistant'
  content: string
  client_message_id: string | null
  created_at: string
}

interface TurnWire {
  id: string
  conversation_id: string
  user_message_id: string
  assistant_message_id: string | null
  status: TurnStatus
  attempt_count: number
  max_attempts: number
  error_code: string | null
  retryable: boolean
  created_at: string
  finished_at: string | null
}

interface PageWire<T> {
  items: T[]
  total: number
  page: number
  page_size: number
}

interface SendMessageWire {
  user_message: MessageWire
  assistant_message: MessageWire | null
  turn: TurnWire | null
}

interface TurnStateWire {
  turn: TurnWire
  assistant_message: MessageWire | null
}

function toConversation(wire: ConversationWire): Conversation {
  return {
    id: wire.id,
    title: wire.title,
    status: wire.status,
    messageCount: wire.message_count,
    createdAt: wire.created_at,
    updatedAt: wire.updated_at,
    lastMessageAt: wire.last_message_at,
    expiresAt: wire.expires_at,
  }
}

function toMessage(wire: MessageWire): Message {
  return {
    id: wire.id,
    conversationId: wire.conversation_id,
    sequenceNumber: wire.sequence_number,
    role: wire.role,
    content: wire.content,
    clientMessageId: wire.client_message_id,
    createdAt: wire.created_at,
  }
}

function toTurn(wire: TurnWire): Turn {
  return {
    id: wire.id,
    conversationId: wire.conversation_id,
    userMessageId: wire.user_message_id,
    assistantMessageId: wire.assistant_message_id,
    status: wire.status,
    attemptCount: wire.attempt_count,
    maxAttempts: wire.max_attempts,
    errorCode: wire.error_code,
    retryable: wire.retryable,
    createdAt: wire.created_at,
    finishedAt: wire.finished_at,
  }
}

function toPage<W, T>(wire: PageWire<W>, map: (item: W) => T): Page<T> {
  return { items: wire.items.map(map), total: wire.total, page: wire.page, pageSize: wire.page_size }
}

function toTurnState(wire: TurnStateWire): TurnState {
  return { turn: toTurn(wire.turn), assistantMessage: wire.assistant_message ? toMessage(wire.assistant_message) : null }
}

// --- Ids ---------------------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** True for a UUID, the only id form the backend uses. */
export function isUuid(value: string): boolean {
  return UUID.test(value)
}

/**
 * Ids often come from the address bar. Anything but a UUID is refused before a path is built, so a
 * crafted id (`../users`, `x?y`) can never reach another endpoint. The UI treats it like 404.
 */
function idSegment(id: string): string {
  if (!isUuid(id)) {
    throw new ApiError({ kind: 'unknown', code: 'invalid_id', message: 'This link is not valid.' })
  }
  return id.toLowerCase()
}

function conversationPath(conversationId: string): string {
  return `/conversations/${idSegment(conversationId)}`
}

function turnPath(conversationId: string, turnId: string): string {
  return `${conversationPath(conversationId)}/turns/${idSegment(turnId)}`
}

/**
 * A new id for one message the user sends. Generate it when the user presses Send and reuse it for
 * every resend of that message: the backend stores a given id once and answers a repeat with 409
 * `duplicate_message`, naming what it stored.
 */
export function newClientMessageId(): string {
  return crypto.randomUUID()
}

/** The page holding the newest messages, as history is returned oldest first. */
export function lastMessagePage(messageCount: number, pageSize: number = DEFAULT_MESSAGE_PAGE_SIZE): number {
  return Math.max(1, Math.ceil(messageCount / pageSize))
}

interface PageOptions {
  page?: number
  pageSize?: number
  signal?: AbortSignal
}

// --- Capabilities ------------------------------------------------------------------------------

/**
 * Whether replies are on and the message length limit, from the backend's configuration. Not tied
 * to a conversation. The answer is checked before use: anything but a boolean and a positive whole
 * number is refused with `invalid_response`, so a malformed answer can never widen the limit or
 * claim replies are on.
 */
export async function getCapabilities(signal?: AbortSignal): Promise<ConversationCapabilities> {
  const { data } = await apiClient.get<unknown>('/conversations/capabilities', { signal })
  if (!isRecord(data)) throw invalidResponse()
  const { assistant_replies: replies, message_max_chars: maxChars } = data
  if (typeof replies !== 'boolean') throw invalidResponse()
  if (typeof maxChars !== 'number' || !Number.isSafeInteger(maxChars) || maxChars < 1) throw invalidResponse()
  return { assistantReplies: replies, messageMaxChars: maxChars }
}

// --- Conversations -----------------------------------------------------------------------------

/** The caller's conversations, most recently active first. */
export async function listConversations({
  page = 1,
  pageSize = DEFAULT_CONVERSATION_PAGE_SIZE,
  signal,
}: PageOptions = {}): Promise<Page<Conversation>> {
  const { data } = await apiClient.get<PageWire<ConversationWire>>('/conversations', {
    params: { page, page_size: pageSize },
    signal,
  })
  return toPage(data, toConversation)
}

/** Starts a conversation. Without a title the backend stores none (`title: null`). */
export async function createConversation(
  options: { title?: string; signal?: AbortSignal } = {},
): Promise<Conversation> {
  const title = options.title?.trim()
  const { data } = await apiClient.post<ConversationWire>('/conversations', title ? { title } : {}, {
    signal: options.signal,
  })
  return toConversation(data)
}

export async function getConversation(conversationId: string, signal?: AbortSignal): Promise<Conversation> {
  const { data } = await apiClient.get<ConversationWire>(conversationPath(conversationId), { signal })
  return toConversation(data)
}

/** Deletes the conversation and all its messages for good. */
export async function deleteConversation(conversationId: string, signal?: AbortSignal): Promise<void> {
  await apiClient.delete(conversationPath(conversationId), { signal })
}

// --- Messages ----------------------------------------------------------------------------------

/** One page of history, oldest first. Use `lastMessagePage` for the newest messages. */
export async function listMessages(
  conversationId: string,
  { page = 1, pageSize = DEFAULT_MESSAGE_PAGE_SIZE, signal }: PageOptions = {},
): Promise<Page<Message>> {
  const { data } = await apiClient.get<PageWire<MessageWire>>(`${conversationPath(conversationId)}/messages`, {
    params: { page, page_size: pageSize },
    signal,
  })
  return toPage(data, toMessage)
}

/**
 * Sends one message. `clientMessageId` comes from `newClientMessageId()` and is reused if the same
 * message is sent again after a network error or timeout (the outcome of that first send is
 * unknown, not failed).
 *
 * The result's `turn` is null while the assistant is disabled: the message is stored and no reply
 * follows. Never assume a reply.
 */
export async function sendMessage(
  conversationId: string,
  message: { content: string; clientMessageId: string },
  signal?: AbortSignal,
): Promise<SendMessageResult> {
  const { data } = await apiClient.post<SendMessageWire>(
    `${conversationPath(conversationId)}/messages`,
    { content: message.content, client_message_id: message.clientMessageId },
    { signal, timeout: TURN_REQUEST_TIMEOUT_MS },
  )
  return {
    userMessage: toMessage(data.user_message),
    assistantMessage: data.assistant_message ? toMessage(data.assistant_message) : null,
    turn: data.turn ? toTurn(data.turn) : null,
  }
}

// --- Turns -------------------------------------------------------------------------------------

interface LatestTurnWire {
  turn: TurnWire | null
  assistant_message: MessageWire | null
}

const TURN_STATUSES: readonly string[] = ['pending', 'processing', 'completed', 'failed', 'cancelled']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isTurnWire(value: unknown): value is TurnWire {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.conversation_id === 'string' &&
    typeof value.user_message_id === 'string' &&
    typeof value.status === 'string' &&
    TURN_STATUSES.includes(value.status) &&
    typeof value.attempt_count === 'number' &&
    typeof value.retryable === 'boolean'
  )
}

function isMessageWire(value: unknown): value is MessageWire {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.sequence_number === 'number' &&
    value.role === 'assistant' &&
    typeof value.content === 'string'
  )
}

function invalidResponse(): ApiError {
  return new ApiError({ kind: 'unknown', code: 'invalid_response', message: 'The server sent an unexpected answer.' })
}

/**
 * The turn of the conversation's highest-numbered user message that has one, with its reply when
 * completed, or null when no message has a turn (for example, all were sent while replies were off).
 *
 * The turn may answer an **older** message than the newest one: show it only with the message whose
 * id is `turn.userMessageId`. The answer is checked before use, because it decides what the screen
 * offers: a malformed one, or one for another conversation, is refused with `invalid_response`.
 */
export async function getLatestTurn(conversationId: string, signal?: AbortSignal): Promise<TurnState | null> {
  const { data } = await apiClient.get<unknown>(`${conversationPath(conversationId)}/turns/latest`, { signal })
  if (!isRecord(data)) throw invalidResponse()
  const wire = data as Partial<LatestTurnWire>
  if (wire.turn === null) {
    if (wire.assistant_message !== null && wire.assistant_message !== undefined) throw invalidResponse()
    return null
  }
  if (!isTurnWire(wire.turn)) throw invalidResponse()
  if (wire.turn.conversation_id.toLowerCase() !== conversationId.toLowerCase()) throw invalidResponse()
  const reply = wire.assistant_message ?? null
  if (reply !== null && !isMessageWire(reply)) throw invalidResponse()
  if (reply !== null && (wire.turn.status !== 'completed' || reply.id !== wire.turn.assistant_message_id)) {
    throw invalidResponse()
  }
  return toTurnState({ turn: wire.turn, assistant_message: reply })
}

/** The turn now, with its reply once completed. */
export async function getTurn(conversationId: string, turnId: string, signal?: AbortSignal): Promise<TurnState> {
  const { data } = await apiClient.get<TurnStateWire>(turnPath(conversationId, turnId), { signal })
  return toTurnState(data)
}

/**
 * Retries a failed turn. `attemptCount` is the count the UI last saw (`turn.attemptCount`), so a
 * retry pressed twice starts one attempt. Refused with 409 `assistant_disabled` while the
 * assistant is disabled.
 */
export async function retryTurn(
  conversationId: string,
  turn: Pick<Turn, 'id' | 'attemptCount'>,
  signal?: AbortSignal,
): Promise<TurnState> {
  const { data } = await apiClient.post<TurnStateWire>(
    `${turnPath(conversationId, turn.id)}/retry`,
    { attempt_count: turn.attemptCount },
    { signal, timeout: TURN_REQUEST_TIMEOUT_MS },
  )
  return toTurnState(data)
}

/**
 * Withdraws a pending or processing turn, which also unblocks a conversation held by a turn left
 * in flight. Cancelling a cancelled turn returns it unchanged. Aborting a send request does not
 * cancel its turn; only this call does.
 */
export async function cancelTurn(conversationId: string, turnId: string, signal?: AbortSignal): Promise<TurnState> {
  const { data } = await apiClient.post<TurnStateWire>(`${turnPath(conversationId, turnId)}/cancel`, undefined, {
    signal,
  })
  return toTurnState(data)
}
