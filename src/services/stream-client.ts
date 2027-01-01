/**
 * Streaming client for backend endpoints that answer with Server-Sent Events (SSE).
 *
 * Axios cannot read a response body incrementally in the browser, so streams use `fetch`.
 * The client shares everything else with `apiClient`: the in-memory access token, the
 * single-flight session refresh and the `ApiError` shape.
 *
 * It parses the SSE wire format only and yields raw `{ event, data, id }` messages. What the
 * events mean (names, JSON payloads, error events) belongs to the conversation API contract,
 * which a feature's own `api.ts` interprets. No event names are assumed here.
 *
 * Authentication: a 401 *before* the stream starts triggers one refresh and one retry, as in
 * `apiClient`. Once the server has answered 200 the status cannot change, so an expiry during
 * a long stream must arrive as an event defined by the contract.
 */
import { ApiError, httpErrorFromBody } from './api-error'
import { API_V1_URL } from './api-paths'
import { endSessionNeedingMfa, refreshSession } from './auth-session'
import { getAccessToken } from './auth-token'

export interface StreamMessage {
  /** The `event:` field; `message` when the server sends none (SSE default). */
  event: string
  /** All `data:` lines of the message, joined with newlines. */
  data: string
  /** The `id:` field, when present. */
  id?: string
}

export interface StreamRequest {
  /** Path relative to `/api/v1`, e.g. `/conversations/123/messages`. */
  path: string
  method?: 'GET' | 'POST'
  /** Sent as JSON. */
  body?: unknown
  /** Aborting ends the stream with an ApiError of kind `cancelled`. */
  signal?: AbortSignal
  /** Fails with kind `timeout` when no bytes arrive for this long. Default 30 s. */
  idleTimeoutMs?: number
}

const DEFAULT_IDLE_TIMEOUT_MS = 30_000

const cancelledError = () =>
  new ApiError({ kind: 'cancelled', code: 'cancelled', message: 'The request was cancelled.' })
const timeoutError = () =>
  new ApiError({ kind: 'timeout', code: 'timeout', message: 'The server took too long to respond.' })
const networkError = () =>
  new ApiError({
    kind: 'network',
    code: 'network_error',
    message: 'Cannot reach the server. Check your connection or try again shortly.',
  })

/**
 * Opens a stream and yields its messages in order. Every failure is thrown as an ApiError.
 * Breaking out of the loop early closes the connection.
 */
export async function* streamRequest(request: StreamRequest): AsyncGenerator<StreamMessage, void, undefined> {
  const { signal, idleTimeoutMs = DEFAULT_IDLE_TIMEOUT_MS } = request
  if (signal?.aborted) throw cancelledError()

  // One controller covers caller aborts, idle timeouts and early exits by the consumer.
  const controller = new AbortController()
  let timedOut = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const armTimer = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, idleTimeoutMs)
  }
  const onCallerAbort = () => controller.abort()
  signal?.addEventListener('abort', onCallerAbort, { once: true })

  const failure = (error: unknown): ApiError => {
    if (timedOut) return timeoutError()
    if (signal?.aborted) return cancelledError()
    if (error instanceof ApiError) return error
    return networkError()
  }

  try {
    armTimer()
    const response = await openWithRefresh(request, controller.signal).catch((error: unknown) => {
      throw failure(error)
    })
    if (!response.body || !isEventStream(response)) {
      throw new ApiError({
        kind: 'unknown',
        code: 'unexpected_response',
        message: 'The server sent an unexpected response.',
        status: response.status,
      })
    }

    const parser = new SseParser()
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    // Cancel the reader directly on abort rather than relying on fetch to fail the body.
    const cancelReader = () => void reader.cancel().catch(() => undefined)
    controller.signal.addEventListener('abort', cancelReader, { once: true })
    try {
      for (;;) {
        armTimer()
        const chunk = await reader.read().catch((error: unknown) => {
          throw failure(error)
        })
        if (controller.signal.aborted) throw failure(undefined)
        if (chunk.done) break
        // The idle timeout measures the server, not the consumer: pause it while messages are handled.
        clearTimeout(timer)
        yield* parser.push(chunk.value)
      }
      // An unterminated final message is discarded, as the SSE specification requires.
    } finally {
      controller.signal.removeEventListener('abort', cancelReader)
      cancelReader() // harmless after the end; releases the body if the consumer stopped early
    }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onCallerAbort)
    controller.abort() // closes the connection if the consumer stopped early
  }
}

async function openWithRefresh(request: StreamRequest, signal: AbortSignal): Promise<Response> {
  const sentWith = getAccessToken()
  const first = await open(request, sentWith, signal)
  if (first.status !== 401) return ensureOk(first, sentWith)

  const unauthorized = await toHttpError(first)
  // If another request already refreshed while this one was in flight, just retry.
  const current = getAccessToken()
  if (!current || current === sentWith) {
    try {
      await refreshSession()
    } catch {
      throw unauthorized // the session is over: AuthProvider has been told and redirects
    }
  }
  const retryWith = getAccessToken()
  return ensureOk(await open(request, retryWith, signal), retryWith)
}

function open(
  { path, method = 'POST', body }: StreamRequest,
  token: string | null,
  signal: AbortSignal,
): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'text/event-stream' }
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  return fetch(`${API_V1_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
    credentials: 'omit', // bearer token only; the refresh cookie never goes to stream endpoints
    cache: 'no-store',
  })
}

async function ensureOk(response: Response, sentWith: string | null): Promise<Response> {
  if (response.ok) return response
  const error = await toHttpError(response)
  // As in api-client: a session that still needs its multi-factor step is ended, not retried.
  if (error.status === 403 && error.code === 'mfa_required') endSessionNeedingMfa(sentWith)
  throw error
}

async function toHttpError(response: Response): Promise<ApiError> {
  const data: unknown = await response.json().catch(() => undefined)
  return httpErrorFromBody(response.status, data, response.headers)
}

function isEventStream(response: Response): boolean {
  return (response.headers.get('Content-Type') ?? '').toLowerCase().startsWith('text/event-stream')
}

/**
 * Incremental parser for the SSE wire format (WHATWG HTML, "Server-sent events").
 * Handles messages split across chunks, CRLF/CR/LF line endings, comments and multi-line data.
 */
export class SseParser {
  private buffer = ''
  private data: string[] = []
  private event = ''
  /** The previous chunk ended with CR: a LF at the start of this one completes that CRLF. */
  private afterCr = false
  // Keep an uninitialised field last: `x = false` followed by `*push()` would parse as `false * push()`.
  private id: string | undefined

  *push(text: string): Generator<StreamMessage> {
    if (this.afterCr && text.startsWith('\n')) text = text.slice(1)
    this.afterCr = text.endsWith('\r')
    this.buffer += text
    for (;;) {
      const match = /\r\n|\r|\n/.exec(this.buffer)
      if (!match) return
      const line = this.buffer.slice(0, match.index)
      this.buffer = this.buffer.slice(match.index + match[0].length)
      const message = this.line(line)
      if (message) yield message
    }
  }

  private line(line: string): StreamMessage | undefined {
    if (line === '') return this.dispatch()
    if (line.startsWith(':')) return undefined // comment / keep-alive

    const colon = line.indexOf(':')
    const field = colon === -1 ? line : line.slice(0, colon)
    let value = colon === -1 ? '' : line.slice(colon + 1)
    if (value.startsWith(' ')) value = value.slice(1)

    if (field === 'data') this.data.push(value)
    else if (field === 'event') this.event = value
    else if (field === 'id' && !value.includes('\0')) this.id = value
    // `retry` and unknown fields are ignored: reconnection is the caller's decision.
    return undefined
  }

  private dispatch(): StreamMessage | undefined {
    const hasData = this.data.length > 0
    const message: StreamMessage = { event: this.event || 'message', data: this.data.join('\n') }
    if (this.id !== undefined) message.id = this.id
    this.data = []
    this.event = ''
    return hasData ? message : undefined
  }
}
