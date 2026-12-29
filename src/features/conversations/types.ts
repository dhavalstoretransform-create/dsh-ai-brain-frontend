/**
 * Conversation data as the UI uses it (camelCase), mapped from the backend's responses in `api.ts`.
 * Shapes follow backend branch `phase-1.2-conversation-intelligence`
 * (`app/modules/conversation/schemas.py`); see
 * docs/architecture/PHASE_1_3_STEP_1_FRONTEND_ARCHITECTURE_AUDIT.md §5.
 *
 * Responses never carry the owner's id, an attempt token, a worker id or lease data, and the
 * frontend never sends a user id: the backend takes the owner from the access token.
 */

export const TURN_STATUSES = ['pending', 'processing', 'completed', 'failed', 'cancelled'] as const

/**
 * - `pending`: accepted, waiting to be worked on (only in a future asynchronous mode).
 * - `processing`: the backend is preparing the reply.
 * - `completed`: the reply is stored (`assistantMessageId` is set).
 * - `failed`: no reply; `errorCode` says why, `retryable` whether the owner may retry now.
 * - `cancelled`: the owner withdrew it.
 */
export type TurnStatus = (typeof TURN_STATUSES)[number]

/** Turn failure codes the backend defines today. Treat any other string as an unknown failure. */
export type KnownTurnErrorCode =
  | 'provider_timeout'
  | 'provider_unavailable'
  | 'provider_rejected'
  | 'invalid_reply'
  | 'processing_error'
  | 'worker_lost'
  | 'conversation_expired'
  | 'conversation_advanced'
  | 'owner_unauthorized'

export interface Conversation {
  id: string
  /** Null unless a title was sent when the conversation was created. */
  title: string | null
  /** `archived` is reserved by the backend; nothing sets it yet. */
  status: 'active' | 'archived' | (string & {})
  messageCount: number
  createdAt: string
  updatedAt: string
  lastMessageAt: string | null
  /** After this time the conversation is gone (404) and later purged. Each message renews it. */
  expiresAt: string
}

export interface Message {
  id: string
  conversationId: string
  /** Position in the conversation, from 1. History is ordered by it. */
  sequenceNumber: number
  role: 'user' | 'assistant'
  content: string
  /** The id the client generated when sending; null for assistant messages. */
  clientMessageId: string | null
  createdAt: string
}

/** The public state of a turn: the work of answering one user message. */
export interface Turn {
  id: string
  conversationId: string
  userMessageId: string
  assistantMessageId: string | null
  status: TurnStatus
  attemptCount: number
  maxAttempts: number
  /** A fixed code (never a provider message). Show frontend-written text for it, never the code. */
  errorCode: KnownTurnErrorCode | (string & {}) | null
  /** Decided by the backend: failed with a retryable code and attempts remain. */
  retryable: boolean
  createdAt: string
  finishedAt: string | null
}

export interface Page<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
}

/**
 * What sending a message returns. While the assistant is disabled (the current backend setting)
 * the message is stored and both `assistantMessage` and `turn` are null: a sent message does not
 * always get a reply.
 */
export interface SendMessageResult {
  userMessage: Message
  assistantMessage: Message | null
  turn: Turn | null
}

/**
 * `GET /conversations/capabilities`: what the backend says a client may rely on before sending.
 * Product facts only, never permissions: every call is still authorized by the backend.
 */
export interface ConversationCapabilities {
  /** Whether a sent message gets a reply (a turn) at all. The send result and turn stay authoritative. */
  assistantReplies: boolean
  /** The longest message the backend accepts, in characters after trimming. */
  messageMaxChars: number
}

/** A turn and, once completed, its reply (reading, retrying or cancelling a turn). */
export interface TurnState {
  turn: Turn
  assistantMessage: Message | null
}
