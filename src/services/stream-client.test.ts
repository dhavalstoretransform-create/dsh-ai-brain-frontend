import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from './api-error'
import { refreshSession } from './auth-session'
import { getAccessToken, setAccessToken } from './auth-token'
import { SseParser, type StreamMessage, streamRequest } from './stream-client'

vi.mock('./auth-session', () => ({ refreshSession: vi.fn() }))
const refreshMock = vi.mocked(refreshSession)

function parseAll(...chunks: string[]): StreamMessage[] {
  const parser = new SseParser()
  return chunks.flatMap((chunk) => [...parser.push(chunk)])
}

/** A response whose body delivers the given chunks, then optionally stays open. */
function sseResponse(chunks: string[], { keepOpen = false, contentType = 'text/event-stream' } = {}) {
  const encoder = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
      if (!keepOpen) controller.close()
    },
  })
  return new Response(body, { status: 200, headers: { 'Content-Type': contentType } })
}

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

/** Rejects with an AbortError when the request's signal aborts, like real fetch. */
function hangingFetch() {
  return (_url: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
    })
}

async function collect(request: Parameters<typeof streamRequest>[0]): Promise<StreamMessage[]> {
  const messages: StreamMessage[] = []
  for await (const message of streamRequest(request)) messages.push(message)
  return messages
}

async function captureError(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise
  } catch (error) {
    if (error instanceof ApiError) return error
    throw error
  }
  throw new Error('Expected the stream to fail')
}

describe('SseParser', () => {
  it('parses events, data and ids', () => {
    expect(parseAll('event: delta\ndata: {"text":"Hi"}\nid: 1\n\n')).toEqual([
      { event: 'delta', data: '{"text":"Hi"}', id: '1' },
    ])
  })

  it('defaults the event name to "message" and joins multi-line data', () => {
    expect(parseAll('data: line one\ndata: line two\n\n')).toEqual([{ event: 'message', data: 'line one\nline two' }])
  })

  it('reassembles messages split across chunks, including a CRLF split in half', () => {
    expect(parseAll('ev', 'ent: a\r', '\ndata: x', 'y\r\n\r', '\n')).toEqual([{ event: 'a', data: 'xy' }])
  })

  it('accepts CR-only line endings', () => {
    expect(parseAll('data: a\r\rdata: b\r\r')).toEqual([
      { event: 'message', data: 'a' },
      { event: 'message', data: 'b' },
    ])
  })

  it('ignores comments, retry and unknown fields, and messages without data', () => {
    expect(parseAll(': keep-alive\n\nretry: 5000\nfoo: bar\n\nevent: ping\n\ndata: kept\n\n')).toEqual([
      { event: 'message', data: 'kept' },
    ])
  })

  it('strips only one leading space and keeps colons inside values', () => {
    expect(parseAll('data:  two spaces: yes\n\ndata:none\n\n')).toEqual([
      { event: 'message', data: ' two spaces: yes' },
      { event: 'message', data: 'none' },
    ])
  })

  it('keeps the last event id across messages, as the specification requires', () => {
    expect(parseAll('id: 7\ndata: a\n\ndata: b\n\n')).toEqual([
      { event: 'message', data: 'a', id: '7' },
      { event: 'message', data: 'b', id: '7' },
    ])
  })
})

describe('streamRequest', () => {
  const fetchMock = vi.fn<typeof fetch>()

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock)
    setAccessToken('token-1')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    fetchMock.mockReset()
    setAccessToken(null)
  })

  it('sends the bearer token and JSON body, and yields messages in order', async () => {
    fetchMock.mockResolvedValue(sseResponse(['data: one\n\n', 'data: two\n\ndata: unterminated']))

    const messages = await collect({ path: '/streams/test', body: { message: 'Hello' } })

    expect(messages.map((m) => m.data)).toEqual(['one', 'two'])
    const [url, init] = fetchMock.mock.calls[0] ?? []
    expect(url).toBe('http://api.test/api/v1/streams/test')
    expect(init).toMatchObject({ method: 'POST', body: '{"message":"Hello"}', credentials: 'omit' })
    expect(init?.headers).toMatchObject({
      Accept: 'text/event-stream',
      Authorization: 'Bearer token-1',
      'Content-Type': 'application/json',
    })
  })

  it('maps an HTTP error body to ApiError', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(403, { error: { code: 'permission_denied', message: 'No.', request_id: 'req-9' } }),
    )

    const error = await captureError(collect({ path: '/streams/test' }))

    expect(error).toMatchObject({ kind: 'http', status: 403, code: 'permission_denied', requestId: 'req-9' })
  })

  it('rejects a successful response that is not an event stream', async () => {
    fetchMock.mockResolvedValue(sseResponse(['{"ok":true}'], { contentType: 'application/json' }))

    const error = await captureError(collect({ path: '/streams/test' }))

    expect(error).toMatchObject({ kind: 'unknown', code: 'unexpected_response' })
  })

  it('refreshes once on a 401 before the stream starts, then retries with the new token', async () => {
    refreshMock.mockImplementation(async () => {
      setAccessToken('token-2')
      return {} as Awaited<ReturnType<typeof refreshSession>>
    })
    fetchMock
      .mockResolvedValueOnce(jsonResponse(401, { error: { code: 'token_expired', message: 'Expired' } }))
      .mockResolvedValueOnce(sseResponse(['data: ok\n\n']))

    const messages = await collect({ path: '/streams/test' })

    expect(messages).toEqual([{ event: 'message', data: 'ok' }])
    expect(refreshMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[1]?.[1]?.headers).toMatchObject({ Authorization: 'Bearer token-2' })
  })

  it('skips the refresh when another request already refreshed the token', async () => {
    fetchMock.mockImplementationOnce(async () => {
      setAccessToken('token-2') // refreshed elsewhere while this request was in flight
      return jsonResponse(401, { error: { code: 'token_expired', message: 'Expired' } })
    })
    fetchMock.mockResolvedValueOnce(sseResponse(['data: ok\n\n']))

    await collect({ path: '/streams/test' })

    expect(refreshMock).not.toHaveBeenCalled()
    expect(fetchMock.mock.calls[1]?.[1]?.headers).toMatchObject({ Authorization: 'Bearer token-2' })
  })

  it('fails with the original 401 when the refresh fails, without retrying', async () => {
    refreshMock.mockRejectedValue(new ApiError({ kind: 'http', status: 401, code: 'invalid', message: 'x' }))
    fetchMock.mockResolvedValue(jsonResponse(401, { error: { code: 'token_expired', message: 'Expired' } }))

    const error = await captureError(collect({ path: '/streams/test' }))

    expect(error).toMatchObject({ status: 401, code: 'token_expired' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('retries a 401 only once', async () => {
    refreshMock.mockImplementation(async () => {
      setAccessToken('token-2')
      return {} as Awaited<ReturnType<typeof refreshSession>>
    })
    fetchMock.mockImplementation(async () => jsonResponse(401, { error: { code: 'token_expired', message: 'x' } }))

    const error = await captureError(collect({ path: '/streams/test' }))

    expect(error.status).toBe(401)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(refreshMock).toHaveBeenCalledTimes(1)
  })

  it('reports a failed connection as a network error', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))

    const error = await captureError(collect({ path: '/streams/test' }))

    expect(error.kind).toBe('network')
  })

  it('stops with kind "cancelled" when the caller aborts mid-stream', async () => {
    const controller = new AbortController()
    let requestSignal: AbortSignal | undefined
    fetchMock.mockImplementation(async (_url, init) => {
      requestSignal = init?.signal ?? undefined
      return sseResponse(['data: first\n\n'], { keepOpen: true })
    })

    const received: string[] = []
    const error = await captureError(
      (async () => {
        for await (const message of streamRequest({ path: '/streams/test', signal: controller.signal })) {
          received.push(message.data)
          controller.abort()
        }
      })(),
    )

    expect(received).toEqual(['first'])
    expect(error.kind).toBe('cancelled')
    expect(requestSignal?.aborted).toBe(true)
  })

  it('does not send anything when the signal is already aborted', async () => {
    const controller = new AbortController()
    controller.abort()

    const error = await captureError(collect({ path: '/streams/test', signal: controller.signal }))

    expect(error.kind).toBe('cancelled')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('times out when the server sends nothing for idleTimeoutMs, before or during the stream', async () => {
    fetchMock.mockImplementationOnce(hangingFetch())
    expect((await captureError(collect({ path: '/streams/test', idleTimeoutMs: 20 }))).kind).toBe('timeout')

    fetchMock.mockResolvedValueOnce(sseResponse(['data: first\n\n'], { keepOpen: true }))
    const received: string[] = []
    const error = await captureError(
      (async () => {
        for await (const message of streamRequest({ path: '/streams/test', idleTimeoutMs: 20 })) {
          received.push(message.data)
        }
      })(),
    )
    expect(received).toEqual(['first'])
    expect(error.kind).toBe('timeout')
  })

  it('does not count time the consumer spends handling a message against the idle timeout', async () => {
    fetchMock.mockResolvedValue(sseResponse(['data: one\n\n', 'data: two\n\n']))

    const received: string[] = []
    for await (const message of streamRequest({ path: '/streams/test', idleTimeoutMs: 20 })) {
      received.push(message.data)
      await new Promise((resolve) => setTimeout(resolve, 60)) // slow consumer
    }

    expect(received).toEqual(['one', 'two'])
  })

  it('closes the connection when the consumer stops reading early', async () => {
    let requestSignal: AbortSignal | undefined
    fetchMock.mockImplementation(async (_url, init) => {
      requestSignal = init?.signal ?? undefined
      return sseResponse(['data: one\n\ndata: two\n\n'], { keepOpen: true })
    })

    for await (const message of streamRequest({ path: '/streams/test' })) {
      expect(message.data).toBe('one')
      break
    }

    expect(requestSignal?.aborted).toBe(true)
  })

  it('never stores anything in web storage', async () => {
    fetchMock.mockResolvedValue(sseResponse(['data: private coaching text\n\n']))

    await collect({ path: '/streams/test' })

    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
    expect(getAccessToken()).toBe('token-1')
  })
})
