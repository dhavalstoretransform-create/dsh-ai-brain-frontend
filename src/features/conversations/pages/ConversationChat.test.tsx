import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '@/features/authentication/AuthProvider'
import { ProtectedRoute } from '@/features/authentication/components/ProtectedRoute'
import { ApiError } from '@/services/api-error'
import { authenticated } from '@/test/auth-fixtures'
import * as api from '../api'
import type { Conversation, Message, Page, SendMessageResult, Turn } from '../types'
import { ConversationDetailPage } from './ConversationDetailPage'
import { ConversationIndexPage } from './ConversationIndexPage'
import { ConversationsPage } from './ConversationsPage'

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>()
  return {
    ...actual,
    listConversations: vi.fn(),
    getConversation: vi.fn(),
    listMessages: vi.fn(),
    sendMessage: vi.fn(),
    getLatestTurn: vi.fn(),
    getCapabilities: vi.fn(),
  }
})

const listConversations = vi.mocked(api.listConversations)
const getConversation = vi.mocked(api.getConversation)
const listMessages = vi.mocked(api.listMessages)
const sendMessage = vi.mocked(api.sendMessage)
const getLatestTurn = vi.mocked(api.getLatestTurn)
const getCapabilities = vi.mocked(api.getCapabilities)

const ID_A = '0b9d6f3c-2a4e-4c1b-9f7a-1d2e3f4a5b6c'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const SECRET = 'BACKEND SECRET TEXT'

function conversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: ID_A,
    title: 'Morning reflections',
    status: 'active',
    messageCount: 2,
    createdAt: '2026-12-27T09:00:00Z',
    updatedAt: '2026-12-28T09:00:00Z',
    lastMessageAt: '2026-12-28T09:00:00Z',
    expiresAt: '2027-01-27T09:00:00Z',
    ...overrides,
  }
}

function message(sequenceNumber: number, overrides: Partial<Message> = {}): Message {
  return {
    id: `00000000-0000-4000-8000-${String(sequenceNumber).padStart(12, '0')}`,
    conversationId: ID_A,
    sequenceNumber,
    role: sequenceNumber % 2 === 1 ? 'user' : 'assistant',
    content: `Message ${sequenceNumber}`,
    clientMessageId: null,
    createdAt: '2026-12-28T09:00:00Z',
    ...overrides,
  }
}

function page<T>(items: T[], total = items.length, pageNumber = 1, pageSize = 50): Page<T> {
  return { items, total, page: pageNumber, pageSize }
}

function turn(overrides: Partial<Turn> = {}): Turn {
  return {
    id: 'aaaaaaaa-0000-4000-8000-000000000001',
    conversationId: ID_A,
    userMessageId: message(3).id,
    assistantMessageId: null,
    status: 'completed',
    attemptCount: 1,
    maxAttempts: 3,
    errorCode: null,
    retryable: false,
    createdAt: '2026-12-28T09:01:00Z',
    finishedAt: '2026-12-28T09:01:05Z',
    ...overrides,
  }
}

/** What the backend returns for a stored message; the assistant is disabled unless told otherwise. */
function stored(content: string, sequenceNumber = 3, extra: Partial<SendMessageResult> = {}): SendMessageResult {
  return {
    userMessage: message(sequenceNumber, { role: 'user', content }),
    assistantMessage: null,
    turn: null,
    ...extra,
  }
}

function http(status: number, code: string, extra: { details?: Record<string, unknown>[]; retryAfterSeconds?: number } = {}) {
  return new ApiError({ kind: 'http', status, code, message: SECRET, requestId: 'req-1', ...extra })
}

// Network and timeout messages are written by the frontend's toApiError, not by the backend.
const timeoutError = () =>
  new ApiError({ kind: 'timeout', code: 'timeout', message: 'The request took too long. Please try again.' })
const networkError = () =>
  new ApiError({ kind: 'network', code: 'network_error', message: 'Could not reach the server. Check your connection.' })

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function LocationProbe() {
  return <span data-testid="location">{useLocation().pathname}</span>
}

function renderChat(permissions: string[] = ['conversations.use']) {
  const router = createMemoryRouter(
    [
      {
        element: (
          <>
            <ProtectedRoute />
            <LocationProbe />
          </>
        ),
        children: [
          {
            path: 'conversations',
            element: <ProtectedRoute permissions={['conversations.use']} />,
            children: [
              {
                element: <ConversationsPage />,
                children: [
                  { index: true, element: <ConversationIndexPage /> },
                  { path: ':conversationId', element: <ConversationDetailPage /> },
                ],
              },
            ],
          },
        ],
      },
      { path: 'login', element: <p>Login page</p> },
    ],
    { initialEntries: [`/conversations/${ID_A}`] },
  )
  render(
    <AuthProvider initialState={authenticated({ permissions })}>
      <RouterProvider router={router} />
    </AuthProvider>,
  )
}

const input = () => screen.getByRole('textbox', { name: 'Message' })
const sendButton = () => screen.getByRole('button', { name: 'Send message' })
const log = () => screen.getByRole('log', { name: 'Messages' })
const bubbles = () => within(log()).getAllByRole('article')
const labels = () => bubbles().map((bubble) => bubble.getAttribute('aria-label'))

async function openChat(messages: Message[] = [message(1), message(2)], total = messages.length) {
  getConversation.mockResolvedValue(conversation({ messageCount: total }))
  listMessages.mockResolvedValue(page(messages, total, Math.max(1, Math.ceil(total / 50))))
  renderChat()
  await screen.findByRole('heading', { level: 1, name: 'Morning reflections' })
}

async function type(text: string) {
  await userEvent.type(input(), text)
}

beforeEach(() => {
  getCapabilities.mockResolvedValue({ assistantReplies: true, messageMaxChars: 4000 })
  listConversations.mockResolvedValue(page([conversation()], 1, 1, 20))
  getLatestTurn.mockResolvedValue(null) // no turn to restore (Step 5.3 has its own tests)
})

describe('message list', () => {
  it('renders stored messages, the user’s as plain text and replies as safe Markdown', async () => {
    await openChat([
      message(1, { content: '**not markdown**' }),
      message(2, { content: '**Bold** and [a link](javascript:alert(1))' }),
    ])

    const [mine, reply] = bubbles()
    expect(labels()).toEqual(['You', 'Assistant'])
    expect(mine).toHaveTextContent('**not markdown**')
    expect(within(reply!).getByText('Bold').tagName).toBe('STRONG')
    expect(within(reply!).queryByRole('link')).not.toBeInTheDocument()
    expect(within(mine!).getByText(/./, { selector: 'time' })).toHaveAttribute('dateTime', '2026-12-28T09:00:00Z')
  })

  it('shows messages in sequence order whatever order they arrive in', async () => {
    await openChat([message(3), message(1), message(2)])

    expect(bubbles().map((bubble) => within(bubble).getByText(/^Message \d$/).textContent)).toEqual([
      'Message 1',
      'Message 2',
      'Message 3',
    ])
  })

  it('shows an empty history with the composer ready', async () => {
    await openChat([], 0)

    expect(screen.getByText('No messages yet. Write the first one below.')).toBeInTheDocument()
    expect(screen.queryByRole('log')).not.toBeInTheDocument()
    expect(input()).toBeEnabled()
    expect(sendButton()).toBeDisabled()
  })
})

describe('composer validation', () => {
  it('refuses blank, oversized and control-character messages without a request', async () => {
    await openChat()

    await type('   ')
    expect(sendButton()).toBeDisabled()
    await userEvent.keyboard('{Enter}')
    expect(sendMessage).not.toHaveBeenCalled()

    fireEvent.change(input(), { target: { value: 'x'.repeat(4000 + 1) } })
    expect(screen.getByRole('alert')).toHaveTextContent('This message is 1 character too long. The limit is 4,000.')
    expect(input()).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByText('4,001 / 4,000')).toBeInTheDocument()
    expect(sendButton()).toBeDisabled()

    fireEvent.change(input(), { target: { value: `bad\u0007bell` } })
    expect(screen.getByRole('alert')).toHaveTextContent('This message contains characters that cannot be sent.')
    expect(sendButton()).toBeDisabled()

    // Exactly at the limit (after trimming) is allowed.
    fireEvent.change(input(), { target: { value: `  ${'x'.repeat(4000)}  ` } })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(sendButton()).toBeEnabled()
    expect(sendMessage).not.toHaveBeenCalled()
  })

  it('starts a new line with Shift+Enter instead of sending', async () => {
    await openChat()

    await type('first{Shift>}{Enter}{/Shift}second')

    expect(input()).toHaveValue('first\nsecond')
    expect(sendMessage).not.toHaveBeenCalled()
  })
})

describe('sending', () => {
  it('shows the message as sending, then as stored with its reply', async () => {
    await openChat()
    const request = deferred<SendMessageResult>()
    sendMessage.mockReturnValueOnce(request.promise)

    await type('  Hello there  {Enter}')

    expect(sendMessage).toHaveBeenCalledWith(ID_A, { content: 'Hello there', clientMessageId: expect.stringMatching(UUID) })
    expect(input()).toHaveValue('')
    expect(input()).toHaveFocus()
    expect(within(bubbles()[2]!).getByText('Hello there')).toBeInTheDocument()
    expect(within(bubbles()[2]!).getByText('Sending…')).toBeInTheDocument()

    await act(async () =>
      request.resolve(
        stored('Hello there', 3, {
          assistantMessage: message(4, { content: 'A *considered* reply' }),
          turn: turn({ assistantMessageId: message(4).id }),
        }),
      ),
    )

    expect(labels()).toEqual(['You', 'Assistant', 'You', 'Assistant'])
    expect(screen.queryByText('Sending…')).not.toBeInTheDocument()
    expect(within(bubbles()[3]!).getByText('considered').tagName).toBe('EM')
    expect(screen.queryByText(/Replies are not available/)).not.toBeInTheDocument()
  })

  it('sends once however often Send is clicked or Enter pressed', async () => {
    await openChat()
    const request = deferred<SendMessageResult>()
    sendMessage.mockReturnValue(request.promise)

    await type('Only once')
    const button = sendButton()
    await userEvent.dblClick(button)
    await userEvent.click(button)
    await type('more{Enter}')

    expect(sendMessage).toHaveBeenCalledTimes(1)
    expect(sendButton()).toBeDisabled()
    expect(input()).toHaveValue('more')

    await act(async () => request.resolve(stored('Only once')))
    expect(sendButton()).toBeEnabled()
  })

  it('gives each new message its own client id and sends nothing else', async () => {
    await openChat()
    sendMessage.mockResolvedValueOnce(stored('First', 3)).mockResolvedValueOnce(stored('Second', 4))

    await type('First{Enter}')
    await screen.findByText('First')
    await type('Second{Enter}')
    await screen.findByText('Second')

    const [first, second] = sendMessage.mock.calls.map((call) => call[1])
    expect(Object.keys(first!).sort()).toEqual(['clientMessageId', 'content'])
    expect(first!.clientMessageId).toMatch(UUID)
    expect(second!.clientMessageId).toMatch(UUID)
    expect(first!.clientMessageId).not.toBe(second!.clientMessageId)
  })

  it('resends a failed message with the same client id, and never by itself', async () => {
    await openChat()
    // 409 conflict: the backend's commit failed and was rolled back, so nothing was stored.
    sendMessage.mockRejectedValueOnce(http(409, 'conflict'))

    await type('Try me{Enter}')

    const status = await screen.findByRole('alert')
    expect(status).toHaveTextContent('Not sent.')
    expect(status).toHaveTextContent('The message could not be saved. Please try again.')
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(sendMessage).toHaveBeenCalledTimes(1)

    sendMessage.mockResolvedValueOnce(stored('Try me'))
    await userEvent.click(screen.getByRole('button', { name: 'Send again' }))

    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(sendMessage).toHaveBeenCalledTimes(2)
    expect(sendMessage.mock.calls[1]![1]).toEqual(sendMessage.mock.calls[0]![1])
    expect(within(bubbles()[2]!).getByText('Try me')).toBeInTheDocument()
  })

  it('puts a failed message back in the composer to edit, as a new submission', async () => {
    await openChat()
    sendMessage.mockRejectedValueOnce(http(409, 'conflict'))
    await type('Fix this{Enter}')
    await screen.findByRole('alert')

    await userEvent.click(screen.getByRole('button', { name: 'Edit' }))

    expect(input()).toHaveValue('Fix this')
    expect(input()).toHaveFocus()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    sendMessage.mockResolvedValueOnce(stored('Fix this, fixed'))
    await type(', fixed{Enter}')
    await screen.findByText('Fix this, fixed')
    expect(sendMessage.mock.calls[1]![1].clientMessageId).not.toBe(sendMessage.mock.calls[0]![1].clientMessageId)
  })
})

describe('unknown outcome', () => {
  it('keeps the message and its id after a timeout, explains, and does not retry or offer edit', async () => {
    await openChat()
    sendMessage.mockRejectedValueOnce(timeoutError())

    await type('Slow one{Enter}')

    const status = await screen.findByRole('alert')
    expect(status).toHaveTextContent('Not confirmed.')
    expect(status).toHaveTextContent('It may already have been saved. Sending it again will not create a second copy.')
    expect(screen.getByText('Slow one')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send again' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(sendMessage).toHaveBeenCalledTimes(1)
  })

  it('resends after a network failure with the same id and shows the stored copy once', async () => {
    await openChat()
    sendMessage.mockRejectedValueOnce(networkError())
    await type('Did it arrive?{Enter}')
    await screen.findByText('Not confirmed.', { exact: false })

    // The first attempt was in fact stored: the backend reports the duplicate.
    const firstId = sendMessage.mock.calls[0]![1].clientMessageId
    sendMessage.mockRejectedValueOnce(
      http(409, 'duplicate_message', { details: [{ message_id: message(3).id, turn_id: null, turn_status: null }] }),
    )
    getConversation.mockResolvedValue(conversation({ messageCount: 3 }))
    listMessages.mockResolvedValue(
      page([message(1), message(2), message(3, { content: 'Did it arrive?', clientMessageId: firstId })], 3),
    )
    await userEvent.click(screen.getByRole('button', { name: 'Send again' }))

    await waitFor(() => expect(screen.queryByText(/Not confirmed/)).not.toBeInTheDocument())
    expect(sendMessage.mock.calls[1]![1].clientMessageId).toBe(firstId)
    expect(screen.getAllByText('Did it arrive?')).toHaveLength(1)
    expect(labels()).toEqual(['You', 'Assistant', 'You'])
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument()
  })

  it('stays unconfirmed if the stored copy cannot be loaded after a duplicate', async () => {
    await openChat()
    sendMessage.mockRejectedValueOnce(http(409, 'duplicate_message'))
    getConversation.mockRejectedValueOnce(networkError())

    await type('Echo{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent('Not confirmed.')
    expect(screen.getByText('Echo')).toBeInTheDocument()
  })
})

describe('server errors leave the outcome unknown (Step 5.8)', () => {
  const SERVER_TEXT = 'The service is temporarily unavailable, so we could not confirm that this message arrived.'

  it.each([
    ['500 internal_error', http(500, 'internal_error')],
    ['500 turn_failed (stored, then the reply failed)', http(500, 'turn_failed')],
    ['502 from a gateway', http(502, 'http_error')],
    ['503 service_unavailable', http(503, 'service_unavailable')],
    ['504 from a gateway', http(504, 'http_error')],
  ])('%s: Not confirmed, Send again only, the message kept', async (_label, error) => {
    await openChat()
    sendMessage.mockRejectedValueOnce(error)

    await type('Maybe saved{Enter}')

    const alerts = await screen.findAllByRole('alert')
    expect(alerts).toHaveLength(1)
    expect(alerts[0]).toHaveTextContent('Not confirmed.')
    expect(alerts[0]).toHaveTextContent(SERVER_TEXT)
    expect(alerts[0]).toHaveTextContent('It may already have been saved. Sending it again will not create a second copy.')
    expect(screen.queryByText(/Not sent/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send again' })).toBeEnabled()
    // The text stays, in its place after the history, and no reply is invented.
    expect(within(bubbles()[2]!).getByText('Maybe saved')).toBeInTheDocument()
    expect(labels()).toEqual(['You', 'Assistant', 'You'])
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(sendMessage).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['an answer that could not be read', new TypeError('bad body')],
    ['an unexpected 4xx', http(400, 'http_error')],
    ['a 409 with an unknown code', http(409, 'something_new')],
  ])('%s is not confirmed either', async (_label, error) => {
    await openChat()
    sendMessage.mockRejectedValueOnce(error)

    await type('Unclear{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent('Not confirmed.')
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send again' })).toBeEnabled()
  })

  it('Send again after a 500 reuses the id and text, adds no second message, and settles once stored', async () => {
    await openChat()
    sendMessage.mockRejectedValueOnce(http(500, 'turn_failed'))
    await type('Once only{Enter}')
    await screen.findByText('Not confirmed.', { exact: false })
    const first = sendMessage.mock.calls[0]![1]

    const retry = deferred<SendMessageResult>()
    sendMessage.mockReturnValueOnce(retry.promise)
    await userEvent.click(screen.getByRole('button', { name: 'Send again' }))

    // While it runs: one message, shown as sending, with no actions to press again.
    expect(screen.getByText('Sending…')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Send again' })).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(bubbles()).toHaveLength(3)
    expect(sendMessage).toHaveBeenCalledTimes(2)
    expect(sendMessage.mock.calls[1]![1]).toEqual(first)

    await act(async () => retry.resolve(stored('Once only')))

    await waitFor(() => expect(screen.queryByText(/Not confirmed|Sending…/)).not.toBeInTheDocument())
    expect(screen.getAllByText('Once only')).toHaveLength(1)
    expect(labels()).toEqual(['You', 'Assistant', 'You'])
  })

  it('a Send again that fails again keeps the same id and text, still not confirmed', async () => {
    await openChat()
    sendMessage.mockRejectedValueOnce(http(502, 'http_error')).mockRejectedValueOnce(timeoutError())
    await type('Persistent{Enter}')
    await screen.findByText('Not confirmed.', { exact: false })

    await userEvent.click(screen.getByRole('button', { name: 'Send again' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Not confirmed.')
    expect(sendMessage).toHaveBeenCalledTimes(2)
    expect(sendMessage.mock.calls[1]![1]).toEqual(sendMessage.mock.calls[0]![1])
    expect(screen.getAllByText('Persistent')).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
  })

  it('after a timeout too, Send again reuses the original id', async () => {
    await openChat()
    sendMessage.mockRejectedValueOnce(timeoutError()).mockResolvedValueOnce(stored('Late'))
    await type('Late{Enter}')
    await screen.findByText('Not confirmed.', { exact: false })

    await userEvent.click(screen.getByRole('button', { name: 'Send again' }))

    await waitFor(() => expect(screen.queryByText(/Not confirmed/)).not.toBeInTheDocument())
    expect(sendMessage.mock.calls[1]![1].clientMessageId).toBe(sendMessage.mock.calls[0]![1].clientMessageId)
  })

  it('a duplicate answer to Send again after a 500 shows the stored copy once', async () => {
    await openChat()
    sendMessage.mockRejectedValueOnce(http(500, 'turn_failed'))
    await type('Stored after all{Enter}')
    await screen.findByText('Not confirmed.', { exact: false })
    const firstId = sendMessage.mock.calls[0]![1].clientMessageId

    sendMessage.mockRejectedValueOnce(
      http(409, 'duplicate_message', { details: [{ message_id: message(3).id, turn_id: null, turn_status: null }] }),
    )
    getConversation.mockResolvedValue(conversation({ messageCount: 3 }))
    listMessages.mockResolvedValue(
      page([message(1), message(2), message(3, { content: 'Stored after all', clientMessageId: firstId })], 3),
    )
    await userEvent.click(screen.getByRole('button', { name: 'Send again' }))

    await waitFor(() => expect(screen.queryByText(/Not confirmed/)).not.toBeInTheDocument())
    expect(sendMessage.mock.calls[1]![1].clientMessageId).toBe(firstId)
    expect(screen.getAllByText('Stored after all')).toHaveLength(1)
    expect(labels()).toEqual(['You', 'Assistant', 'You'])
  })

  it('never sends two requests at once: other Send again buttons wait, and a double click sends once', async () => {
    await openChat()
    sendMessage.mockRejectedValueOnce(http(500, 'internal_error')).mockRejectedValueOnce(http(504, 'http_error'))
    await type('First{Enter}')
    await screen.findByText('Not confirmed.', { exact: false })
    await type('Second{Enter}')
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Send again' })).toHaveLength(2))

    const retry = deferred<SendMessageResult>()
    sendMessage.mockReturnValueOnce(retry.promise)
    await userEvent.dblClick(screen.getAllByRole('button', { name: 'Send again' })[0]!)

    expect(sendMessage).toHaveBeenCalledTimes(3)
    const waiting = screen.getByRole('button', { name: 'Send again' })
    expect(waiting).toBeDisabled()
    await userEvent.click(waiting)
    expect(sendMessage).toHaveBeenCalledTimes(3)

    await act(async () => retry.resolve(stored('First')))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send again' })).toBeEnabled())
    expect(screen.getAllByText('Second')).toHaveLength(1)
  })
})

describe('refusals that prove nothing was stored stay "Not sent" with Edit (Step 5.8)', () => {
  it.each([
    ['422 validation_error', http(422, 'validation_error')],
    ['413 payload_too_large', http(413, 'payload_too_large')],
    ['429 rate_limited', http(429, 'rate_limited')],
    ['409 conflict (rolled back)', http(409, 'conflict')],
    ['409 turn_in_progress', http(409, 'turn_in_progress')],
    ['403 permission_denied', http(403, 'permission_denied')],
  ])('%s', async (_label, error) => {
    await openChat()
    sendMessage.mockRejectedValueOnce(error)

    await type('Refused{Enter}')

    const status = await screen.findByRole('alert')
    expect(status).toHaveTextContent('Not sent.')
    expect(screen.queryByText(/Not confirmed/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send again' })).toBeEnabled()
  })
})

describe('backend refusals', () => {
  it('explains a rate limit with the wait from Retry-After, keeping the message', async () => {
    await openChat()
    sendMessage.mockRejectedValueOnce(http(429, 'rate_limited', { retryAfterSeconds: 30 }))

    await type('Again{Enter}')

    const status = await screen.findByRole('alert')
    expect(status).toHaveTextContent('You are sending messages too quickly. Please wait 30 seconds and try again.')
    expect(screen.getByRole('button', { name: 'Send again' })).toBeEnabled()
    expect(sendMessage).toHaveBeenCalledTimes(1)
  })

  it('offers no Send again when the usage limit is reached, only Edit, and never resends (Phase 1.4.7)', async () => {
    await openChat()
    sendMessage.mockRejectedValueOnce(http(429, 'usage_limit_reached', { details: [{ retryable: false }] }))

    await type('Over{Enter}')

    const status = await screen.findByRole('alert')
    expect(status).toHaveTextContent('You have reached your usage limit for now, so this message was not sent.')
    expect(status).not.toHaveTextContent(SECRET)
    expect(screen.queryByRole('button', { name: 'Send again' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument()
    expect(sendMessage).toHaveBeenCalledTimes(1)
  })

  it('offers a manual Send again when the assistant is busy, with the wait, and does not retry by itself', async () => {
    await openChat()
    sendMessage.mockRejectedValueOnce(
      http(429, 'provider_capacity_reached', { details: [{ retryable: true }], retryAfterSeconds: 120 }),
    )

    await type('Busy{Enter}')

    const status = await screen.findByRole('alert')
    expect(status).toHaveTextContent(
      'The assistant is busy right now, so this message was not sent. Please try again in 2 minutes.',
    )
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument()
    const again = screen.getByRole('button', { name: 'Send again' })
    expect(again).toBeEnabled()
    expect(sendMessage).toHaveBeenCalledTimes(1)

    sendMessage.mockResolvedValueOnce(stored('Busy'))
    await userEvent.click(again)
    await waitFor(() => expect(sendMessage).toHaveBeenCalledTimes(2))
  })

  it('treats a duplicate on first send as already stored and reloads the newest messages', async () => {
    await openChat()
    sendMessage.mockRejectedValueOnce(http(409, 'duplicate_message'))
    getConversation.mockResolvedValue(conversation({ messageCount: 3 }))
    listMessages.mockResolvedValue(page([message(1), message(2), message(3, { content: 'Twice?' })], 3))

    await type('Twice?{Enter}')

    await waitFor(() => expect(labels()).toEqual(['You', 'Assistant', 'You']))
    expect(screen.getAllByText('Twice?')).toHaveLength(1)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('explains that a reply is still being prepared (active turn) without discarding the message', async () => {
    await openChat()
    sendMessage.mockRejectedValueOnce(
      http(409, 'turn_in_progress', { details: [{ turn_id: 'secret-turn', status: 'processing', attempt_count: 1 }] }),
    )

    await type('Next question{Enter}')

    const status = await screen.findByRole('alert')
    expect(status).toHaveTextContent('Not sent.')
    expect(status).toHaveTextContent('A reply to an earlier message is still being prepared.')
    expect(screen.queryByText(/secret-turn/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument()
  })

  it('explains a validation error in its own words', async () => {
    await openChat()
    sendMessage.mockRejectedValueOnce(
      http(422, 'validation_error', { details: [{ field: 'body.content', message: SECRET }] }),
    )

    await type('Odd{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent('This message cannot be sent. Check its length and try again.')
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument()
  })

  it('shows not found and drops the conversation when it is gone at send time', async () => {
    await openChat()
    getConversation.mockRejectedValue(http(404, 'not_found'))
    sendMessage.mockRejectedValueOnce(http(404, 'not_found'))

    await type('Hello?{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent('Conversation not found')
    await waitFor(() => expect(screen.queryByRole('link', { name: /Morning reflections/ })).not.toBeInTheDocument())
  })

  it('shows a session that has ended, without the backend text', async () => {
    await openChat()
    sendMessage.mockRejectedValueOnce(http(401, 'not_authenticated'))

    await type('Still there?{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent('Your session has ended. Please sign in again.')
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument()
  })

  it('shows access denied when the backend refuses the user (403)', async () => {
    await openChat()
    sendMessage.mockRejectedValueOnce(http(403, 'permission_denied'))

    await type('Let me in{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent('Your account cannot use conversations.')
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument()
  })

  it('never shows the chat, or sends, without the conversations permission', async () => {
    renderChat(['knowledge.read'])

    expect(await screen.findByRole('heading', { name: 'Access denied' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Message' })).not.toBeInTheDocument()
    expect(getConversation).not.toHaveBeenCalled()
    expect(sendMessage).not.toHaveBeenCalled()
  })
})

describe('assistant disabled', () => {
  it('shows the stored message with no reply, no fake reply and no typing indicator', async () => {
    await openChat()
    sendMessage.mockResolvedValueOnce(stored('Anyone there?'))

    await type('Anyone there?{Enter}')

    expect(await screen.findByText('Your messages are saved. Replies are not available at the moment.')).toBeInTheDocument()
    expect(labels()).toEqual(['You', 'Assistant', 'You'])
    expect(screen.queryByText(/Sending…|typing|thinking/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(input()).toBeEnabled()
  })

  it('notes a turn that failed, in frontend words', async () => {
    await openChat()
    sendMessage.mockResolvedValueOnce(
      stored('Hard question', 3, { turn: turn({ status: 'failed', errorCode: 'provider_timeout', retryable: true }) }),
    )

    await type('Hard question{Enter}')

    expect(await screen.findByText('The reply took too long to prepare.')).toBeInTheDocument()
    expect(screen.queryByText(/provider_timeout/)).not.toBeInTheDocument()
  })
})

describe('older messages', () => {
  it('loads earlier pages on request, without duplicates, in order', async () => {
    getConversation.mockResolvedValue(conversation({ messageCount: 52 }))
    listMessages
      .mockResolvedValueOnce(page([message(51), message(52)], 52, 2, 50))
      // Overlaps the page already shown (e.g. after a message was stored meanwhile).
      .mockResolvedValueOnce(page([message(49), message(50), message(51)], 52, 1, 50))
    renderChat()
    await screen.findByRole('heading', { level: 1 })

    await userEvent.click(screen.getByRole('button', { name: 'Load earlier messages' }))

    await waitFor(() => expect(bubbles()).toHaveLength(4))
    expect(bubbles().map((bubble) => within(bubble).getByText(/^Message \d+$/).textContent)).toEqual([
      'Message 49',
      'Message 50',
      'Message 51',
      'Message 52',
    ])
    expect(listMessages).toHaveBeenLastCalledWith(ID_A, expect.objectContaining({ page: 1, pageSize: 50 }))
    expect(screen.queryByRole('button', { name: 'Load earlier messages' })).not.toBeInTheDocument()
  })

  it('keeps an earlier-messages failure inline, with the history intact', async () => {
    getConversation.mockResolvedValue(conversation({ messageCount: 52 }))
    listMessages.mockResolvedValueOnce(page([message(51), message(52)], 52, 2, 50)).mockRejectedValueOnce(networkError())
    renderChat()
    await screen.findByRole('heading', { level: 1 })

    await userEvent.click(screen.getByRole('button', { name: 'Load earlier messages' }))

    expect(await screen.findByText(/Earlier messages could not be loaded/)).toBeInTheDocument()
    expect(bubbles()).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Load earlier messages' })).toBeEnabled()
  })
})

describe('scrolling', () => {
  // jsdom has no layout: give every element a height of 100px per message bubble inside it, and a
  // scrollTop that remembers what was set.
  const scrollTops = new WeakMap<Element, number>()
  let restore: () => void = () => {}

  beforeEach(() => {
    const height = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight')
    const top = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')
    Object.defineProperty(Element.prototype, 'scrollHeight', {
      configurable: true,
      get(this: Element) {
        return this.querySelectorAll('article').length * 100
      },
    })
    Object.defineProperty(Element.prototype, 'scrollTop', {
      configurable: true,
      get(this: Element) {
        return scrollTops.get(this) ?? 0
      },
      set(this: Element, value: number) {
        scrollTops.set(this, value)
      },
    })
    restore = () => {
      if (height) Object.defineProperty(Element.prototype, 'scrollHeight', height)
      if (top) Object.defineProperty(Element.prototype, 'scrollTop', top)
    }
  })

  afterEach(() => restore())

  const scroller = () => log().parentElement!.parentElement!

  it('opens at the newest message, keeps the reader’s place when earlier ones load, and follows new ones', async () => {
    getConversation.mockResolvedValue(conversation({ messageCount: 54 }))
    listMessages
      .mockResolvedValueOnce(page([message(51), message(52), message(53), message(54)], 54, 2, 50))
      .mockResolvedValueOnce(page([message(49), message(50)], 54, 1, 50))
    renderChat()
    await screen.findByRole('heading', { level: 1 })

    expect(scroller().scrollTop).toBe(400)

    // The reader scrolls up to message 52 (100px down), then loads earlier messages.
    scroller().scrollTop = 100
    fireEvent.scroll(scroller())
    await userEvent.click(screen.getByRole('button', { name: 'Load earlier messages' }))
    await waitFor(() => expect(bubbles()).toHaveLength(6))

    // Two bubbles (200px) were added above: message 52 is still in the same place on screen.
    expect(scroller().scrollTop).toBe(300)

    sendMessage.mockResolvedValueOnce(stored('Newest', 55))
    await type('Newest{Enter}')
    await screen.findByText('Newest')

    expect(scroller().scrollTop).toBe(700)
  })
})
