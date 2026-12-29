import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '@/features/authentication/AuthProvider'
import { ProtectedRoute } from '@/features/authentication/components/ProtectedRoute'
import { ApiError } from '@/services/api-error'
import { authenticated } from '@/test/auth-fixtures'
import * as api from '../api'
import { useTurns } from '../hooks/useTurns'
import type { Conversation, Message, Page, Turn, TurnState } from '../types'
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
    getTurn: vi.fn(),
    retryTurn: vi.fn(),
    cancelTurn: vi.fn(),
    getCapabilities: vi.fn(),
  }
})

const listConversations = vi.mocked(api.listConversations)
const getConversation = vi.mocked(api.getConversation)
const listMessages = vi.mocked(api.listMessages)
const sendMessage = vi.mocked(api.sendMessage)
const getLatestTurn = vi.mocked(api.getLatestTurn)
const getTurn = vi.mocked(api.getTurn)
const retryTurn = vi.mocked(api.retryTurn)
const cancelTurn = vi.mocked(api.cancelTurn)
const getCapabilities = vi.mocked(api.getCapabilities)

const ID_A = '0b9d6f3c-2a4e-4c1b-9f7a-1d2e3f4a5b6c'
const ID_B = '5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b'
const TURN_ID = 'aaaaaaaa-0000-4000-8000-00000000000a'
const SECRET = 'BACKEND SECRET TEXT'

function conversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: ID_A,
    title: 'Morning reflections',
    status: 'active',
    messageCount: 3,
    createdAt: '2026-12-27T09:00:00Z',
    updatedAt: '2026-12-28T09:00:00Z',
    lastMessageAt: '2026-12-28T09:00:00Z',
    expiresAt: '2027-01-27T09:00:00Z',
    ...overrides,
  }
}

/** Odd sequence numbers are user messages unless overridden; content defaults to "Message N". */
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

const user = (sequenceNumber: number, content = `Message ${sequenceNumber}`) =>
  message(sequenceNumber, { role: 'user', content })

function turn(overrides: Partial<Turn> = {}): Turn {
  return {
    id: TURN_ID,
    conversationId: ID_A,
    userMessageId: message(3).id,
    assistantMessageId: null,
    status: 'processing',
    attemptCount: 1,
    maxAttempts: 3,
    errorCode: null,
    retryable: false,
    createdAt: '2026-12-28T09:01:00Z',
    finishedAt: null,
    ...overrides,
  }
}

const failedTurn = (overrides: Partial<Turn> = {}) =>
  turn({ status: 'failed', errorCode: 'provider_timeout', retryable: true, finishedAt: 'x', ...overrides })

const state = (t: Turn, assistantMessage: Message | null = null): TurnState => ({ turn: t, assistantMessage })

function page<T>(items: T[], total = items.length, pageNumber = 1, pageSize = 50): Page<T> {
  return { items, total, page: pageNumber, pageSize }
}

function http(status: number, code: string, extra: { retryAfterSeconds?: number } = {}) {
  return new ApiError({ kind: 'http', status, code, message: SECRET, requestId: 'req-1', ...extra })
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function renderChat(id = ID_A) {
  const router = createMemoryRouter(
    [
      {
        element: <ProtectedRoute />,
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
    { initialEntries: [`/conversations/${id}`] },
  )
  const view = render(
    <AuthProvider initialState={authenticated({ permissions: ['conversations.use'] })}>
      <RouterProvider router={router} />
    </AuthProvider>,
  )
  return { router, unmount: view.unmount }
}

const bubbles = () => within(screen.getByRole('log', { name: 'Messages' })).getAllByRole('article')
const bubbleWith = (text: string) => bubbles().find((bubble) => within(bubble).queryByText(text))!
const STATUS_TEXT = /Preparing a reply|Waiting for the reply|took too long|could not be prepared|was cancelled/

/** Opens conversation A with `messages` and the latest-turn answer `latest`. */
async function open(messages: Message[], latest: TurnState | null | Promise<TurnState | null>) {
  getConversation.mockResolvedValue(conversation({ messageCount: messages.length }))
  listMessages.mockResolvedValue(page(messages))
  getLatestTurn.mockImplementation(() => Promise.resolve(latest))
  const rendered = renderChat()
  await screen.findByRole('heading', { level: 1, name: 'Morning reflections' })
  return rendered
}

function noInternals() {
  const text = document.body.textContent ?? ''
  expect(text).not.toContain(TURN_ID)
  expect(text).not.toContain(SECRET)
  expect(text).not.toMatch(/attempt|provider_timeout|invalid_response/i)
}

beforeEach(() => {
  getCapabilities.mockResolvedValue({ assistantReplies: true, messageMaxChars: 4000 })
  listConversations.mockResolvedValue(page([conversation(), conversation({ id: ID_B, title: 'Evening notes' })], 2, 1, 20))
})

describe('restoring each state when a conversation opens', () => {
  it('shows nothing extra for a conversation with no turns, and asks once', async () => {
    await open([user(1), user(2), user(3)], null)

    await waitFor(() => expect(getLatestTurn).toHaveBeenCalledWith(ID_A, expect.any(AbortSignal)))
    expect(screen.queryByText(STATUS_TEXT)).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(bubbles()).toHaveLength(3)
    expect(getLatestTurn).toHaveBeenCalledTimes(1)
  })

  it('restores a completed turn as its stored reply, shown once', async () => {
    const reply = message(4, { content: 'A considered reply' })
    await open(
      [user(1), message(2), user(3), reply],
      state(turn({ status: 'completed', assistantMessageId: reply.id, finishedAt: 'x' }), reply),
    )

    await waitFor(() => expect(getLatestTurn).toHaveBeenCalled())
    expect(screen.getAllByText('A considered reply')).toHaveLength(1)
    expect(within(bubbleWith('Message 3')).queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByText(STATUS_TEXT)).not.toBeInTheDocument()
  })

  it('restores a failed turn with its explanation and Retry', async () => {
    await open([user(1), message(2), user(3)], state(failedTurn()))

    const mine = bubbleWith('Message 3')
    expect(await within(mine).findByText('The reply took too long to prepare.')).toBeInTheDocument()
    expect(within(mine).getByRole('button', { name: 'Retry reply' })).toBeEnabled()
    noInternals()
  })

  it('restores a cancelled turn without a reply', async () => {
    await open([user(1), message(2), user(3)], state(turn({ status: 'cancelled', finishedAt: 'x' })))

    const mine = bubbleWith('Message 3')
    expect(
      await within(mine).findByText('The reply was cancelled. Nothing will be added for this message.'),
    ).toBeInTheDocument()
    expect(within(mine).queryByRole('button')).not.toBeInTheDocument()
  })

  it('restores a processing turn with Cancel and Check again, and does not poll', async () => {
    await open([user(1), message(2), user(3)], state(turn()))

    const mine = bubbleWith('Message 3')
    expect(await within(mine).findByText('Preparing a reply…')).toBeInTheDocument()
    expect(within(mine).getByRole('button', { name: 'Cancel reply' })).toBeEnabled()
    expect(within(mine).getByRole('button', { name: 'Check again' })).toBeEnabled()
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(getLatestTurn).toHaveBeenCalledTimes(1)
    expect(getTurn).not.toHaveBeenCalled()
  })

  it('restores a pending turn as waiting', async () => {
    await open([user(1), message(2), user(3)], state(turn({ status: 'pending', attemptCount: 0 })))

    const mine = bubbleWith('Message 3')
    expect(await within(mine).findByText('Waiting for the reply to start.')).toBeInTheDocument()
    expect(within(mine).getByRole('button', { name: 'Cancel reply' })).toBeInTheDocument()
  })
})

describe('message-to-turn association', () => {
  it('shows the restored turn under the user message it names, and nowhere else', async () => {
    await open([user(1, 'First'), message(2), user(3, 'Second')], state(failedTurn()))

    expect(await within(bubbleWith('Second')).findByText('The reply took too long to prepare.')).toBeInTheDocument()
    expect(within(bubbleWith('First')).queryByText(STATUS_TEXT)).not.toBeInTheDocument()
    expect(screen.getAllByText('The reply took too long to prepare.')).toHaveLength(1)
  })

  it('keeps a latest turn that answers an older message under that message, without Retry', async () => {
    // Message 1 has a failed turn; 2 and 3 were sent while replies were off and have none.
    await open(
      [user(1, 'Old question'), user(2, 'Sent while off'), user(3, 'Newest, no turn')],
      state(failedTurn({ userMessageId: message(1).id })),
    )

    const old = bubbleWith('Old question')
    expect(await within(old).findByText('The reply took too long to prepare.')).toBeInTheDocument()
    // The backend retries only the reply to the newest message, so Retry is not offered here.
    expect(within(old).queryByRole('button', { name: 'Retry reply' })).not.toBeInTheDocument()
    expect(within(bubbleWith('Newest, no turn')).queryByText(STATUS_TEXT)).not.toBeInTheDocument()
    expect(within(bubbleWith('Sent while off')).queryByText(STATUS_TEXT)).not.toBeInTheDocument()
    // Chronological order is untouched.
    expect(bubbles().map((bubble) => within(bubble).getByText(/Old|Sent|Newest/).textContent)).toEqual([
      'Old question',
      'Sent while off',
      'Newest, no turn',
    ])
  })

  it('shows nothing when the newest message has no turn and the turn’s message is not loaded', async () => {
    // The turn answers a message on an earlier page; the newest message has no turn.
    await open([user(51, 'Newest, no turn')], state(failedTurn({ userMessageId: message(7).id })))

    await waitFor(() => expect(getLatestTurn).toHaveBeenCalled())
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(screen.queryByText(STATUS_TEXT)).not.toBeInTheDocument()
    expect(within(bubbleWith('Newest, no turn')).queryByRole('button')).not.toBeInTheDocument()
  })
})

describe('reload and navigation', () => {
  it('restores the same state after a browser reload', async () => {
    const first = await open([user(1), message(2), user(3)], state(failedTurn()))
    await screen.findByText('The reply took too long to prepare.')
    first.unmount()

    // A reload starts from nothing: a new app, the same answers from the backend.
    renderChat()
    expect(await screen.findByText('The reply took too long to prepare.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry reply' })).toBeEnabled()
    expect(getLatestTurn).toHaveBeenCalledTimes(2)
  })

  it('restores each conversation’s own state when switching between them', async () => {
    getConversation.mockImplementation(async (id) =>
      id === ID_B ? conversation({ id: ID_B, title: 'Evening notes', messageCount: 1 }) : conversation(),
    )
    listMessages.mockImplementation(async (id) =>
      page(id === ID_B ? [message(1, { conversationId: ID_B, content: 'B message' })] : [user(1), message(2), user(3)]),
    )
    getLatestTurn.mockImplementation(async (id) => (id === ID_B ? null : state(failedTurn())))
    const { router } = renderChat()
    expect(await screen.findByText('The reply took too long to prepare.')).toBeInTheDocument()

    await act(async () => router.navigate(`/conversations/${ID_B}`))
    await screen.findByRole('heading', { level: 1, name: 'Evening notes' })
    await waitFor(() => expect(getLatestTurn).toHaveBeenLastCalledWith(ID_B, expect.any(AbortSignal)))
    expect(screen.queryByText(STATUS_TEXT)).not.toBeInTheDocument()

    await act(async () => router.navigate(`/conversations/${ID_A}`))
    expect(await screen.findByText('The reply took too long to prepare.')).toBeInTheDocument()
    expect(getLatestTurn.mock.calls.map(([id]) => id)).toEqual([ID_A, ID_B, ID_A])
  })

  it('drops a restore that answers after the user moved to another conversation', async () => {
    const lateA = deferred<TurnState | null>()
    getConversation.mockImplementation(async (id) =>
      id === ID_B ? conversation({ id: ID_B, title: 'Evening notes', messageCount: 1 }) : conversation(),
    )
    listMessages.mockImplementation(async (id) =>
      page(id === ID_B ? [message(1, { conversationId: ID_B, content: 'B message' })] : [user(1), message(2), user(3)]),
    )
    getLatestTurn.mockImplementation((id) => (id === ID_B ? Promise.resolve(null) : lateA.promise))
    const { router } = renderChat()
    await screen.findByRole('heading', { level: 1, name: 'Morning reflections' })
    await waitFor(() => expect(getLatestTurn).toHaveBeenCalledTimes(1))
    const signal = getLatestTurn.mock.calls[0]![1]!

    await act(async () => router.navigate(`/conversations/${ID_B}`))
    await screen.findByRole('heading', { level: 1, name: 'Evening notes' })
    await act(async () => lateA.resolve(state(failedTurn())))

    expect(signal.aborted).toBe(true)
    expect(screen.queryByText(STATUS_TEXT)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Retry|Cancel/ })).not.toBeInTheDocument()
  })

  it('does not let a slow restore overwrite a newer state from a send', async () => {
    const late = deferred<TurnState | null>()
    await open([user(1), message(2)], late.promise)
    const reply = message(4, { content: 'Fresh reply' })
    sendMessage.mockResolvedValueOnce({
      userMessage: user(3, 'Question three'),
      assistantMessage: reply,
      turn: turn({ status: 'completed', assistantMessageId: reply.id, finishedAt: 'y' }),
    })

    await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Question three{Enter}')
    await screen.findByText('Fresh reply')
    // The restore started before the send and describes the same turn as it was then.
    await act(async () => late.resolve(state(turn())))

    expect(screen.queryByText('Preparing a reply…')).not.toBeInTheDocument()
    expect(screen.getByText('Fresh reply')).toBeInTheDocument()
  })
})

describe('restore failures', () => {
  it('keeps the messages, explains a server error and restores on Try again', async () => {
    getConversation.mockResolvedValue(conversation())
    listMessages.mockResolvedValue(page([user(1), message(2), user(3)]))
    getLatestTurn.mockRejectedValueOnce(http(500, 'internal_error')).mockResolvedValueOnce(state(failedTurn()))
    renderChat()

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('The status of the latest reply could not be loaded. Please try again.')
    expect(bubbles()).toHaveLength(3) // the conversation is not treated as missing
    noInternals()

    await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('The reply took too long to prepare.')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it.each([
    ['a network failure', new ApiError({ kind: 'network', code: 'network_error', message: 'x' }), 'Check your connection and try again.', true],
    ['a rate limit with Retry-After', http(429, 'rate_limited', { retryAfterSeconds: 9 }), 'please wait 9 seconds and try again.', true],
    ['a rate limit without Retry-After', http(429, 'rate_limited'), 'please wait a minute and try again.', true],
    ['an ended session', http(401, 'not_authenticated'), 'Your session has ended. Please sign in again.', false],
    ['access denied', http(403, 'permission_denied'), 'Your account cannot use conversations.', true],
    ['an invalid response', new ApiError({ kind: 'unknown', code: 'invalid_response', message: SECRET }), 'Please try again.', true],
  ])('explains %s in its own words', async (_label, error, text, offersTryAgain) => {
    getConversation.mockResolvedValue(conversation())
    listMessages.mockResolvedValue(page([user(1), message(2), user(3)]))
    getLatestTurn.mockRejectedValue(error)
    renderChat()

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(text)
    expect(within(alert).queryByRole('button', { name: 'Try again' }) !== null).toBe(offersTryAgain)
    expect(bubbles()).toHaveLength(3)
    expect(screen.queryByText(STATUS_TEXT)).not.toBeInTheDocument()
    noInternals()
  })

  it('treats 404 from the restore as a missing conversation, not a missing turn', async () => {
    getConversation.mockResolvedValueOnce(conversation()).mockRejectedValue(http(404, 'not_found'))
    listMessages.mockResolvedValue(page([user(1), message(2), user(3)]))
    getLatestTurn.mockRejectedValue(http(404, 'not_found'))
    renderChat()

    expect(await screen.findByText(/This conversation was not found/)).toBeInTheDocument()
    noInternals()
  })
})

describe('actions after restoration', () => {
  it('retries a restored failed turn and shows the reply', async () => {
    await open([user(1), message(2), user(3)], state(failedTurn()))
    const reply = message(4, { content: 'Second try worked' })
    retryTurn.mockResolvedValueOnce(
      state(turn({ status: 'completed', attemptCount: 2, assistantMessageId: reply.id, finishedAt: 'z' }), reply),
    )

    await userEvent.click(await screen.findByRole('button', { name: 'Retry reply' }))

    expect(retryTurn).toHaveBeenCalledWith(ID_A, { id: TURN_ID, attemptCount: 1 }, expect.any(AbortSignal))
    expect(await screen.findByText('Second try worked')).toBeInTheDocument()
    expect(screen.queryByText('The reply took too long to prepare.')).not.toBeInTheDocument()
    expect(sendMessage).not.toHaveBeenCalled()
  })

  it('cancels a restored processing turn', async () => {
    await open([user(1), message(2), user(3)], state(turn()))
    cancelTurn.mockResolvedValueOnce(state(turn({ status: 'cancelled', finishedAt: 'z' })))

    await userEvent.click(await screen.findByRole('button', { name: 'Cancel reply' }))

    expect(cancelTurn).toHaveBeenCalledWith(ID_A, TURN_ID, expect.any(AbortSignal))
    expect(
      await screen.findByText('The reply was cancelled. Nothing will be added for this message.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel reply' })).not.toBeInTheDocument()
  })
})

describe('restore guards (useTurns)', () => {
  function setup() {
    const onReply = vi.fn()
    const hook = renderHook(() =>
      useTurns({ conversationId: ID_A, onReply, onRepliesUnavailable: vi.fn(), onGone: vi.fn() }),
    )
    return { hook, onReply }
  }
  const reply = message(4, { content: 'Late reply' })
  const completed = () => state(turn({ status: 'completed', assistantMessageId: reply.id, finishedAt: 'z' }), reply)

  it('ignores a restore that answers after the screen is gone', async () => {
    const { hook, onReply } = setup()
    const late = deferred<TurnState | null>()
    getLatestTurn.mockReturnValueOnce(late.promise)

    act(() => hook.result.current.restore())
    const signal = getLatestTurn.mock.calls[0]![1]!
    hook.unmount()
    await act(async () => late.resolve(completed()))

    expect(signal.aborted).toBe(true)
    expect(onReply).not.toHaveBeenCalled()
  })

  it('applies only the newest of two restores', async () => {
    const { hook } = setup()
    const first = deferred<TurnState | null>()
    getLatestTurn.mockReturnValueOnce(first.promise).mockResolvedValueOnce(state(failedTurn()))

    act(() => hook.result.current.restore())
    await act(async () => hook.result.current.restore())
    await act(async () => first.resolve(state(turn())))

    expect(hook.result.current.byMessage[message(3).id]!.turn.status).toBe('failed')
    expect(hook.result.current.restoreState).toEqual({ status: 'done' })
  })
})
