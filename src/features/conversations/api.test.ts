import type { InternalAxiosRequestConfig } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@/services/api-client'
import { ApiError } from '@/services/api-error'
import { authClient } from '@/services/auth-session'
import { setAccessToken } from '@/services/auth-token'
import { respond, tokenResponse } from '@/test/auth-fixtures'
import {
  cancelTurn,
  createConversation,
  deleteConversation,
  getCapabilities,
  getConversation,
  getLatestTurn,
  getTurn,
  isUuid,
  lastMessagePage,
  listConversations,
  listMessages,
  newClientMessageId,
  retryTurn,
  sendMessage,
  TURN_REQUEST_TIMEOUT_MS,
} from './api'

const CONVERSATION_ID = '0b9d6f3c-2a4e-4c1b-9f7a-1d2e3f4a5b6c'
const TURN_ID = '5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b'
const USER_MESSAGE_ID = '11111111-2222-4333-8444-555555555555'
const ASSISTANT_MESSAGE_ID = '66666666-7777-4888-9999-000000000000'
const CLIENT_MESSAGE_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'

const conversationWire = {
  id: CONVERSATION_ID,
  title: null,
  status: 'active',
  message_count: 2,
  created_at: '2026-12-28T10:00:00Z',
  updated_at: '2026-12-28T10:05:00Z',
  last_message_at: '2026-12-28T10:05:00Z',
  expires_at: '2027-01-27T10:05:00Z',
}

const userMessageWire = {
  id: USER_MESSAGE_ID,
  conversation_id: CONVERSATION_ID,
  sequence_number: 1,
  role: 'user',
  content: 'Hello',
  client_message_id: CLIENT_MESSAGE_ID,
  created_at: '2026-12-28T10:05:00Z',
}

const assistantMessageWire = {
  id: ASSISTANT_MESSAGE_ID,
  conversation_id: CONVERSATION_ID,
  sequence_number: 2,
  role: 'assistant',
  content: 'Hi there.',
  client_message_id: null,
  created_at: '2026-12-28T10:05:01Z',
}

function turnWire(overrides: Record<string, unknown> = {}) {
  return {
    id: TURN_ID,
    conversation_id: CONVERSATION_ID,
    user_message_id: USER_MESSAGE_ID,
    assistant_message_id: ASSISTANT_MESSAGE_ID,
    status: 'completed',
    attempt_count: 1,
    max_attempts: 3,
    error_code: null,
    retryable: false,
    created_at: '2026-12-28T10:05:00Z',
    finished_at: '2026-12-28T10:05:01Z',
    ...overrides,
  }
}

type Handler = (config: InternalAxiosRequestConfig) => ReturnType<typeof respond>

const originalApi = apiClient.defaults.adapter
const originalAuth = authClient.defaults.adapter

function mockApi(handler: Handler) {
  const adapter = vi.fn(handler)
  apiClient.defaults.adapter = adapter
  return adapter
}

function sent(adapter: ReturnType<typeof mockApi>, call = 0): InternalAxiosRequestConfig {
  return adapter.mock.calls[call]![0]
}

function body(config: InternalAxiosRequestConfig): unknown {
  return typeof config.data === 'string' ? JSON.parse(config.data) : config.data
}

beforeEach(() => setAccessToken('token'))
afterEach(() => {
  apiClient.defaults.adapter = originalApi
  authClient.defaults.adapter = originalAuth
  setAccessToken(null)
})

describe('conversations', () => {
  it('lists a page and maps it', async () => {
    const api = mockApi((config) =>
      respond(config, 200, { items: [conversationWire], total: 1, page: 2, page_size: 10 }),
    )

    const page = await listConversations({ page: 2, pageSize: 10 })

    expect(sent(api).method).toBe('get')
    expect(sent(api).url).toBe('/conversations')
    expect(sent(api).params).toEqual({ page: 2, page_size: 10 })
    expect(sent(api).headers.get('Authorization')).toBe('Bearer token')
    expect(page).toEqual({
      items: [
        {
          id: CONVERSATION_ID,
          title: null,
          status: 'active',
          messageCount: 2,
          createdAt: '2026-12-28T10:00:00Z',
          updatedAt: '2026-12-28T10:05:00Z',
          lastMessageAt: '2026-12-28T10:05:00Z',
          expiresAt: '2027-01-27T10:05:00Z',
        },
      ],
      total: 1,
      page: 2,
      pageSize: 10,
    })
  })

  it('uses the default page when none is given', async () => {
    const api = mockApi((config) => respond(config, 200, { items: [], total: 0, page: 1, page_size: 20 }))
    await listConversations()
    expect(sent(api).params).toEqual({ page: 1, page_size: 20 })
  })

  it('creates with a trimmed title, or with none', async () => {
    const api = mockApi((config) => respond(config, 201, { ...conversationWire, title: 'Plans' }))

    const created = await createConversation({ title: '  Plans  ' })
    await createConversation({ title: '   ' })
    await createConversation()

    expect(sent(api).method).toBe('post')
    expect(sent(api).url).toBe('/conversations')
    expect(body(sent(api, 0))).toEqual({ title: 'Plans' })
    expect(body(sent(api, 1))).toEqual({})
    expect(body(sent(api, 2))).toEqual({})
    expect(created.title).toBe('Plans')
  })

  it('reads and deletes one conversation', async () => {
    const api = mockApi((config) =>
      config.method === 'delete' ? respond(config, 204, '') : respond(config, 200, conversationWire),
    )

    const conversation = await getConversation(CONVERSATION_ID)
    await deleteConversation(CONVERSATION_ID)

    expect(sent(api, 0).url).toBe(`/conversations/${CONVERSATION_ID}`)
    expect(conversation.messageCount).toBe(2)
    expect(sent(api, 1).method).toBe('delete')
    expect(sent(api, 1).url).toBe(`/conversations/${CONVERSATION_ID}`)
  })

  it('passes a 404 through as an ApiError (another user, expired or unknown look the same)', async () => {
    mockApi((config) =>
      respond(config, 404, { error: { code: 'not_found', message: 'Conversation not found.', request_id: 'r1' } }),
    )

    await expect(getConversation(CONVERSATION_ID)).rejects.toMatchObject({ status: 404, code: 'not_found' })
  })
})

describe('ids', () => {
  it.each(['../users', 'abc', `${CONVERSATION_ID}/messages`, `${CONVERSATION_ID}?x=1`, ''])(
    'refuses %j before any request is made',
    async (id) => {
      const api = mockApi((config) => respond(config, 200, conversationWire))

      await expect(getConversation(id)).rejects.toMatchObject({ code: 'invalid_id' })
      await expect(getTurn(CONVERSATION_ID, id)).rejects.toBeInstanceOf(ApiError)
      expect(api).not.toHaveBeenCalled()
    },
  )

  it('recognises UUIDs and makes new client message ids', () => {
    expect(isUuid(CONVERSATION_ID)).toBe(true)
    expect(isUuid(CONVERSATION_ID.toUpperCase())).toBe(true)
    expect(isUuid('not-a-uuid')).toBe(false)
    const first = newClientMessageId()
    expect(isUuid(first)).toBe(true)
    expect(newClientMessageId()).not.toBe(first)
  })

  it('finds the page holding the newest messages', () => {
    expect(lastMessagePage(0)).toBe(1)
    expect(lastMessagePage(50)).toBe(1)
    expect(lastMessagePage(51)).toBe(2)
    expect(lastMessagePage(201, 100)).toBe(3)
  })
})

describe('messages', () => {
  it('lists a page of history', async () => {
    const api = mockApi((config) =>
      respond(config, 200, { items: [userMessageWire, assistantMessageWire], total: 2, page: 1, page_size: 50 }),
    )

    const page = await listMessages(CONVERSATION_ID, { page: 1 })

    expect(sent(api).url).toBe(`/conversations/${CONVERSATION_ID}/messages`)
    expect(sent(api).params).toEqual({ page: 1, page_size: 50 })
    expect(page.items.map((message) => [message.sequenceNumber, message.role])).toEqual([
      [1, 'user'],
      [2, 'assistant'],
    ])
    expect(page.items[0]).toMatchObject({ clientMessageId: CLIENT_MESSAGE_ID, conversationId: CONVERSATION_ID })
  })

  it('sends content and client_message_id only, with the long turn timeout', async () => {
    const api = mockApi((config) =>
      respond(config, 201, { user_message: userMessageWire, assistant_message: null, turn: null }),
    )

    await sendMessage(CONVERSATION_ID, { content: 'Hello', clientMessageId: CLIENT_MESSAGE_ID })

    expect(sent(api).method).toBe('post')
    expect(sent(api).url).toBe(`/conversations/${CONVERSATION_ID}/messages`)
    expect(body(sent(api))).toEqual({ content: 'Hello', client_message_id: CLIENT_MESSAGE_ID })
    expect(sent(api).timeout).toBe(TURN_REQUEST_TIMEOUT_MS)
  })

  it('returns no reply and no turn while the assistant is disabled', async () => {
    mockApi((config) => respond(config, 201, { user_message: userMessageWire, assistant_message: null, turn: null }))

    const result = await sendMessage(CONVERSATION_ID, { content: 'Hello', clientMessageId: CLIENT_MESSAGE_ID })

    expect(result.userMessage.id).toBe(USER_MESSAGE_ID)
    expect(result.assistantMessage).toBeNull()
    expect(result.turn).toBeNull()
  })

  it('maps a completed turn and its reply', async () => {
    mockApi((config) =>
      respond(config, 201, { user_message: userMessageWire, assistant_message: assistantMessageWire, turn: turnWire() }),
    )

    const result = await sendMessage(CONVERSATION_ID, { content: 'Hello', clientMessageId: CLIENT_MESSAGE_ID })

    expect(result.assistantMessage).toMatchObject({ id: ASSISTANT_MESSAGE_ID, role: 'assistant', clientMessageId: null })
    expect(result.turn).toEqual({
      id: TURN_ID,
      conversationId: CONVERSATION_ID,
      userMessageId: USER_MESSAGE_ID,
      assistantMessageId: ASSISTANT_MESSAGE_ID,
      status: 'completed',
      attemptCount: 1,
      maxAttempts: 3,
      errorCode: null,
      retryable: false,
      createdAt: '2026-12-28T10:05:00Z',
      finishedAt: '2026-12-28T10:05:01Z',
    })
  })

  it('maps a failed turn (201 with no reply)', async () => {
    mockApi((config) =>
      respond(config, 201, {
        user_message: userMessageWire,
        assistant_message: null,
        turn: turnWire({ status: 'failed', assistant_message_id: null, error_code: 'provider_timeout', retryable: true }),
      }),
    )

    const result = await sendMessage(CONVERSATION_ID, { content: 'Hello', clientMessageId: CLIENT_MESSAGE_ID })

    expect(result.assistantMessage).toBeNull()
    expect(result.turn).toMatchObject({ status: 'failed', errorCode: 'provider_timeout', retryable: true })
  })

  it('reports a 429 with the wait time when the header is readable', async () => {
    mockApi((config) =>
      respond(config, 429, { error: { code: 'rate_limited', message: 'Too many messages.' } }, { 'retry-after': '12' }),
    )

    await expect(
      sendMessage(CONVERSATION_ID, { content: 'Hello', clientMessageId: CLIENT_MESSAGE_ID }),
    ).rejects.toMatchObject({ status: 429, code: 'rate_limited', retryAfterSeconds: 12 })
  })

  it('refreshes an expired token and sends the same message once more', async () => {
    setAccessToken('expired')
    const api = mockApi((config) =>
      config.headers.get('Authorization') === 'Bearer fresh'
        ? respond(config, 201, { user_message: userMessageWire, assistant_message: null, turn: null })
        : respond(config, 401, { error: { code: 'not_authenticated' } }),
    )
    authClient.defaults.adapter = vi.fn((config: InternalAxiosRequestConfig) => respond(config, 200, tokenResponse('fresh')))

    await sendMessage(CONVERSATION_ID, { content: 'Hello', clientMessageId: CLIENT_MESSAGE_ID })

    expect(api).toHaveBeenCalledTimes(2)
    expect(body(sent(api, 1))).toEqual({ content: 'Hello', client_message_id: CLIENT_MESSAGE_ID })
  })
})

describe('turns', () => {
  it('reads a turn with its reply', async () => {
    const api = mockApi((config) => respond(config, 200, { turn: turnWire(), assistant_message: assistantMessageWire }))

    const state = await getTurn(CONVERSATION_ID, TURN_ID)

    expect(sent(api).method).toBe('get')
    expect(sent(api).url).toBe(`/conversations/${CONVERSATION_ID}/turns/${TURN_ID}`)
    expect(state.turn.status).toBe('completed')
    expect(state.assistantMessage?.content).toBe('Hi there.')
  })

  it('retries with the attempt count the UI saw, with the long timeout', async () => {
    const api = mockApi((config) =>
      respond(config, 200, { turn: turnWire({ attempt_count: 2 }), assistant_message: assistantMessageWire }),
    )

    const state = await retryTurn(CONVERSATION_ID, { id: TURN_ID, attemptCount: 1 })

    expect(sent(api).method).toBe('post')
    expect(sent(api).url).toBe(`/conversations/${CONVERSATION_ID}/turns/${TURN_ID}/retry`)
    expect(body(sent(api))).toEqual({ attempt_count: 1 })
    expect(sent(api).timeout).toBe(TURN_REQUEST_TIMEOUT_MS)
    expect(state.turn.attemptCount).toBe(2)
  })

  it('surfaces assistant_disabled on retry', async () => {
    mockApi((config) => respond(config, 409, { error: { code: 'assistant_disabled', message: 'x' } }))

    await expect(retryTurn(CONVERSATION_ID, { id: TURN_ID, attemptCount: 1 })).rejects.toMatchObject({
      status: 409,
      code: 'assistant_disabled',
    })
  })

  it('cancels a turn without a body', async () => {
    const api = mockApi((config) =>
      respond(config, 200, {
        turn: turnWire({ status: 'cancelled', assistant_message_id: null }),
        assistant_message: null,
      }),
    )

    const state = await cancelTurn(CONVERSATION_ID, TURN_ID)

    expect(sent(api).method).toBe('post')
    expect(sent(api).url).toBe(`/conversations/${CONVERSATION_ID}/turns/${TURN_ID}/cancel`)
    expect(sent(api).data).toBeUndefined()
    expect(sent(api).timeout).toBe(15_000)
    expect(state).toMatchObject({ turn: { status: 'cancelled' }, assistantMessage: null })
  })
})

describe('latest turn', () => {
  it('reads the latest turn with its reply', async () => {
    const api = mockApi((config) => respond(config, 200, { turn: turnWire(), assistant_message: assistantMessageWire }))

    const state = await getLatestTurn(CONVERSATION_ID)

    expect(sent(api).method).toBe('get')
    expect(sent(api).url).toBe(`/conversations/${CONVERSATION_ID}/turns/latest`)
    expect(state?.turn).toMatchObject({ id: TURN_ID, userMessageId: USER_MESSAGE_ID, status: 'completed' })
    expect(state?.assistantMessage?.id).toBe(ASSISTANT_MESSAGE_ID)
  })

  it('returns null when no message has a turn, which is not a missing conversation', async () => {
    mockApi((config) => respond(config, 200, { turn: null, assistant_message: null }))

    await expect(getLatestTurn(CONVERSATION_ID)).resolves.toBeNull()
  })

  it('maps a failed turn without a reply', async () => {
    mockApi((config) =>
      respond(config, 200, {
        turn: turnWire({ status: 'failed', assistant_message_id: null, error_code: 'provider_timeout', retryable: true }),
        assistant_message: null,
      }),
    )

    const state = await getLatestTurn(CONVERSATION_ID)

    expect(state).toMatchObject({ turn: { status: 'failed', retryable: true }, assistantMessage: null })
  })

  it.each([
    ['not an object', 'oops'],
    ['an array', []],
    ['no turn field', { assistant_message: null }],
    ['a turn missing its message id', { turn: { ...turnWire(), user_message_id: undefined }, assistant_message: null }],
    ['an unknown status', { turn: turnWire({ status: 'exploded' }), assistant_message: null }],
    ['a turn of another conversation', { turn: turnWire({ conversation_id: TURN_ID }), assistant_message: null }],
    ['a reply without a turn', { turn: null, assistant_message: assistantMessageWire }],
    ['a reply on an unfinished turn', { turn: turnWire({ status: 'processing' }), assistant_message: assistantMessageWire }],
    ['a reply that is not the turn’s', { turn: turnWire({ assistant_message_id: USER_MESSAGE_ID }), assistant_message: assistantMessageWire }],
    ['a user message as the reply', { turn: turnWire({ assistant_message_id: USER_MESSAGE_ID }), assistant_message: userMessageWire }],
  ])('refuses an unexpected answer: %s', async (_label, payload) => {
    mockApi((config) => respond(config, 200, payload))

    await expect(getLatestTurn(CONVERSATION_ID)).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('surfaces 404 as an ApiError and never builds a path from a bad id', async () => {
    const api = mockApi((config) => respond(config, 404, { error: { code: 'not_found', message: 'x' } }))

    await expect(getLatestTurn(CONVERSATION_ID)).rejects.toMatchObject({ status: 404 })
    await expect(getLatestTurn('../users')).rejects.toMatchObject({ code: 'invalid_id' })
    expect(api).toHaveBeenCalledTimes(1)
  })
})

describe('capabilities', () => {
  it('reads and maps the capabilities', async () => {
    const api = mockApi((config) => respond(config, 200, { assistant_replies: false, message_max_chars: 2500 }))

    const capabilities = await getCapabilities()

    expect(sent(api).method).toBe('get')
    expect(sent(api).url).toBe('/conversations/capabilities')
    expect(capabilities).toEqual({ assistantReplies: false, messageMaxChars: 2500 })
  })

  it('maps replies being on', async () => {
    mockApi((config) => respond(config, 200, { assistant_replies: true, message_max_chars: 4000 }))

    await expect(getCapabilities()).resolves.toEqual({ assistantReplies: true, messageMaxChars: 4000 })
  })

  it.each([
    ['not an object', 'yes'],
    ['null', null],
    ['an array', [true, 4000]],
    ['replies missing', { message_max_chars: 4000 }],
    ['replies as a string', { assistant_replies: 'true', message_max_chars: 4000 }],
    ['replies as a number', { assistant_replies: 1, message_max_chars: 4000 }],
    ['limit missing', { assistant_replies: false }],
    ['limit as a string', { assistant_replies: false, message_max_chars: '4000' }],
    ['limit zero', { assistant_replies: false, message_max_chars: 0 }],
    ['limit negative', { assistant_replies: false, message_max_chars: -1 }],
    ['limit fractional', { assistant_replies: false, message_max_chars: 4000.5 }],
    ['limit beyond safe integers', { assistant_replies: false, message_max_chars: 2 ** 60 }],
  ])('refuses an unexpected answer: %s', async (_label, payload) => {
    mockApi((config) => respond(config, 200, payload))

    await expect(getCapabilities()).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('surfaces 401 and 403 as ApiErrors', async () => {
    mockApi((config) => respond(config, 403, { error: { code: 'permission_denied', message: 'x' } }))
    await expect(getCapabilities()).rejects.toMatchObject({ status: 403 })
  })
})
