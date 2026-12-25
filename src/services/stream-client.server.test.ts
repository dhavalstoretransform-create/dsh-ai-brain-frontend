// @vitest-environment node
/**
 * Runs the stream client against a real local HTTP server, so chunked transfer, real
 * network chunk boundaries and connection teardown are exercised, not just mocks.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { refreshSession } from './auth-session'
import { setAccessToken } from './auth-token'
import { streamRequest } from './stream-client'

const server = vi.hoisted(() => ({ baseUrl: '' }))

vi.mock('./api-paths', () => ({
  get API_V1_URL() {
    return `${server.baseUrl}/api/v1`
  },
}))
vi.mock('./auth-session', () => ({ refreshSession: vi.fn() }))
const refreshMock = vi.mocked(refreshSession)

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

let httpServer: Server
let closedConnections = 0
let received: { authorization?: string; body: string }[] = []

async function handle(req: IncomingMessage, res: ServerResponse) {
  let body = ''
  for await (const chunk of req) body += String(chunk)
  received.push({ authorization: req.headers.authorization, body })
  res.on('close', () => {
    if (!res.writableEnded) closedConnections += 1
  })

  if (req.headers.authorization !== 'Bearer fresh-token') {
    res.writeHead(401, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: { code: 'token_expired', message: 'Expired', request_id: 'req-1' } }))
    return
  }

  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' })
  if (req.url?.endsWith('/endless')) {
    for (let i = 0; !res.destroyed && i < 200; i += 1) {
      res.write(`data: tick ${i}\n\n`)
      await sleep(10)
    }
    res.end()
    return
  }

  // A message deliberately split mid-field and mid-line across separate network writes.
  for (const piece of [': connected\n\n', 'event: delta\nda', 'ta: Hel', 'lo\n\n', 'event: delta\ndata: world\r\n\r\n']) {
    res.write(piece)
    await sleep(15)
  }
  res.end('event: done\ndata: {}\n\n')
}

beforeAll(async () => {
  httpServer = createServer((req, res) => void handle(req, res))
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve))
  server.baseUrl = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`
})

afterAll(() => new Promise<void>((resolve) => httpServer.close(() => resolve())))

beforeEach(() => {
  received = []
  closedConnections = 0
  setAccessToken('expired-token')
  refreshMock.mockImplementation(async () => {
    setAccessToken('fresh-token')
    return {} as Awaited<ReturnType<typeof refreshSession>>
  })
})

describe('streamRequest against a local server', () => {
  it('refreshes after a 401, then parses a stream delivered in uneven chunks', async () => {
    const messages = []
    for await (const message of streamRequest({ path: '/streams/test', body: { message: 'Hi' } })) {
      messages.push(message)
    }

    expect(messages).toEqual([
      { event: 'delta', data: 'Hello' },
      { event: 'delta', data: 'world' },
      { event: 'done', data: '{}' },
    ])
    expect(received.map((r) => r.authorization)).toEqual(['Bearer expired-token', 'Bearer fresh-token'])
    expect(received[1]?.body).toBe('{"message":"Hi"}')
  })

  it('closes the server connection when the caller aborts', async () => {
    setAccessToken('fresh-token')
    const controller = new AbortController()
    let count = 0

    await expect(
      (async () => {
        for await (const message of streamRequest({ path: '/streams/endless', signal: controller.signal })) {
          expect(message.data).toBe(`tick ${count}`)
          count += 1
          if (count === 3) controller.abort()
        }
      })(),
    ).rejects.toMatchObject({ kind: 'cancelled' })

    await vi.waitFor(() => expect(closedConnections).toBe(1))
    expect(count).toBe(3)
  })
})
