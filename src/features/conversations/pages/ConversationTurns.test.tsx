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
import type { Conversation, Message, Page, SendMessageResult, Turn, TurnState } from '../types'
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
    getTurn: vi.fn(),
    retryTurn: vi.fn(),
    cancelTurn: vi.fn(),
    getLatestTurn: vi.fn(),
    getCapabilities: vi.fn(),
  }
})

const listConversations = vi.mocked(api.listConversations)
const getConversation = vi.mocked(api.getConversation)
const listMessages = vi.mocked(api.listMessages)
const sendMessage = vi.mocked(api.sendMessage)
const getTurn = vi.mocked(api.getTurn)
const retryTurn = vi.mocked(api.retryTurn)
const cancelTurn = vi.mocked(api.cancelTurn)
const getLatestTurn = vi.mocked(api.getLatestTurn)
const getCapabilities = vi.mocked(api.getCapabilities)

const ID_A = '0b9d6f3c-2a4e-4c1b-9f7a-1d2e3f4a5b6c'
const ID_B = '5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b'
const TURN_ID = 'aaaaaaaa-0000-4000-8000-00000000000a'
const OTHER_TURN_ID = 'bbbbbbbb-0000-4000-8000-00000000000b'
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
  turn({ status: 'failed', errorCode: 'provider_timeout', retryable: true, finishedAt: '2026-12-28T09:02:00Z', ...overrides })

const reply = (sequenceNumber = 4, content = 'A considered reply') =>
  message(sequenceNumber, { role: 'assistant', content })

function state(t: Turn, assistantMessage: Message | null = null): TurnState {
  return { turn: t, assistantMessage }
}

/** A send that stored message 3 with the given turn (and reply, when completed). */
function sent(t: Turn | null, assistantMessage: Message | null = null): SendMessageResult {
  return { userMessage: message(3, { content: 'Question three' }), assistantMessage, turn: t }
}

function page<T>(items: T[], total = items.length, pageNumber = 1, pageSize = 50): Page<T> {
  return { items, total, page: pageNumber, pageSize }
}

function http(status: number, code: string, extra: { details?: Record<string, unknown>[]; retryAfterSeconds?: number } = {}) {
  return new ApiError({ kind: 'http', status, code, message: SECRET, requestId: 'req-1', ...extra })
}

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

function renderChat(path = `/conversations/${ID_A}`) {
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
    { initialEntries: [path] },
  )
  render(
    <AuthProvider initialState={authenticated({ permissions: ['conversations.use'] })}>
      <RouterProvider router={router} />
    </AuthProvider>,
  )
  return router
}

const log = () => screen.getByRole('log', { name: 'Messages' })
const bubbles = () => within(log()).getAllByRole('article')
const bubbleWith = (text: string) => bubbles().find((bubble) => within(bubble).queryByText(text))!
const input = () => screen.getByRole('textbox', { name: 'Message' })

async function openChat(messages: Message[] = [message(1), message(2)]) {
  getConversation.mockResolvedValue(conversation({ messageCount: messages.length }))
  listMessages.mockResolvedValue(page(messages, messages.length))
  const router = renderChat()
  await screen.findByRole('heading', { level: 1, name: 'Morning reflections' })
  return router
}

/** Opens the chat and sends "Question three", which comes back with `result`. */
async function sendWith(result: SendMessageResult) {
  await openChat()
  sendMessage.mockResolvedValueOnce(result)
  await userEvent.type(input(), 'Question three{Enter}')
  await screen.findByText('Question three')
  // From now on the history the backend returns includes what was stored.
  const stored = [message(1), message(2), result.userMessage, ...(result.assistantMessage ? [result.assistantMessage] : [])]
  listMessages.mockResolvedValue(page(stored, stored.length))
  getConversation.mockResolvedValue(conversation({ messageCount: stored.length }))
}

function noInternals() {
  const text = document.body.textContent ?? ''
  expect(text).not.toContain(TURN_ID)
  expect(text).not.toContain(SECRET)
  expect(text).not.toMatch(/attempt|provider_timeout|processing_error|conversation_advanced/i)
}

beforeEach(() => {
  getCapabilities.mockResolvedValue({ assistantReplies: true, messageMaxChars: 4000 })
  listConversations.mockResolvedValue(page([conversation()], 1, 1, 20))
  getLatestTurn.mockResolvedValue(null)
})

describe('turn states under their message', () => {
  it('shows a pending turn as waiting, with Cancel and Check again', async () => {
    await sendWith(sent(turn({ status: 'pending', attemptCount: 0 })))

    const mine = bubbleWith('Question three')
    expect(within(mine).getByText('Waiting for the reply to start.')).toBeInTheDocument()
    expect(within(mine).getByRole('button', { name: 'Cancel reply' })).toBeEnabled()
    expect(within(mine).getByRole('button', { name: 'Check again' })).toBeEnabled()
    expect(within(mine).queryByRole('button', { name: 'Retry reply' })).not.toBeInTheDocument()
    noInternals()
  })

  it('shows a processing turn as preparing, without simulating progress or polling', async () => {
    await sendWith(sent(turn()))

    const mine = bubbleWith('Question three')
    expect(within(mine).getByText('Preparing a reply…')).toBeInTheDocument()
    expect(within(mine).getByRole('button', { name: 'Cancel reply' })).toBeInTheDocument()
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(getTurn).not.toHaveBeenCalled() // no timer-driven reads
    noInternals()
  })

  it('shows a completed turn as its stored reply and nothing else', async () => {
    await sendWith(sent(turn({ status: 'completed', assistantMessageId: reply().id, finishedAt: 'x' }), reply()))

    expect(bubbles().map((bubble) => bubble.getAttribute('aria-label'))).toEqual(['You', 'Assistant', 'You', 'Assistant'])
    expect(within(bubbles()[3]!).getByText('A considered reply')).toBeInTheDocument()
    const mine = bubbleWith('Question three')
    expect(within(mine).queryByRole('button')).not.toBeInTheDocument()
    expect(within(mine).queryByText(/reply/i)).not.toBeInTheDocument()
  })

  it('explains a failed turn and offers Retry only when the backend allows it', async () => {
    await sendWith(sent(failedTurn()))

    const mine = bubbleWith('Question three')
    expect(within(mine).getByText('The reply took too long to prepare.')).toBeInTheDocument()
    expect(within(mine).getByRole('button', { name: 'Retry reply' })).toBeEnabled()
    expect(within(mine).queryByRole('button', { name: 'Cancel reply' })).not.toBeInTheDocument()
    noInternals()
  })

  it('does not offer Retry for a failure the backend marks not retryable', async () => {
    await sendWith(sent(failedTurn({ errorCode: 'conversation_advanced', retryable: false })))

    const mine = bubbleWith('Question three')
    expect(within(mine).getByText('A newer message was sent, so this reply was skipped.')).toBeInTheDocument()
    expect(within(mine).queryByRole('button')).not.toBeInTheDocument()
  })

  it('explains a cancelled turn without a reply', async () => {
    await sendWith(sent(turn({ status: 'cancelled', finishedAt: 'x' })))

    const mine = bubbleWith('Question three')
    expect(within(mine).getByText('The reply was cancelled. Nothing will be added for this message.')).toBeInTheDocument()
    expect(within(mine).queryByRole('button')).not.toBeInTheDocument()
    expect(bubbles().filter((bubble) => bubble.getAttribute('aria-label') === 'Assistant')).toHaveLength(1)
  })
})

describe('retry', () => {
  it('retries the same turn, adds the reply and sends no new message', async () => {
    await sendWith(sent(failedTurn()))
    const completed = turn({ status: 'completed', attemptCount: 2, assistantMessageId: reply().id, finishedAt: 'y' })
    retryTurn.mockResolvedValueOnce(state(completed, reply()))

    await userEvent.click(screen.getByRole('button', { name: 'Retry reply' }))

    expect(retryTurn).toHaveBeenCalledWith(ID_A, { id: TURN_ID, attemptCount: 1 }, expect.any(AbortSignal))
    expect(await screen.findByText('A considered reply')).toBeInTheDocument()
    expect(screen.queryByText('The reply took too long to prepare.')).not.toBeInTheDocument()
    expect(sendMessage).toHaveBeenCalledTimes(1)
    expect(screen.getAllByText('Question three')).toHaveLength(1)
    noInternals()
  })

  it('keeps the failed turn and explains a retry failure in frontend words', async () => {
    await sendWith(sent(failedTurn()))
    retryTurn.mockRejectedValueOnce(http(500, 'internal_error'))

    await userEvent.click(screen.getByRole('button', { name: 'Retry reply' }))

    const mine = bubbleWith('Question three')
    expect(await within(mine).findByRole('alert')).toHaveTextContent(
      'The service is temporarily unavailable. Please try again shortly.',
    )
    expect(within(mine).getByRole('button', { name: 'Retry reply' })).toBeEnabled()
    expect(getTurn).not.toHaveBeenCalled() // a plain failure needs no re-read
    noInternals()
  })

  it('refreshes the turn when the backend says it changed (409) and shows where it stands', async () => {
    await sendWith(sent(failedTurn()))
    retryTurn.mockRejectedValueOnce(
      http(409, 'turn_attempts_exhausted', { details: [{ turn_id: TURN_ID, status: 'failed', attempt_count: 3 }] }),
    )
    getTurn.mockResolvedValueOnce(state(failedTurn({ attemptCount: 3, retryable: false })))

    await userEvent.click(screen.getByRole('button', { name: 'Retry reply' }))

    const mine = bubbleWith('Question three')
    expect(await within(mine).findByRole('alert')).toHaveTextContent('This reply has been tried as many times as allowed.')
    await waitFor(() => expect(within(mine).queryByRole('button', { name: 'Retry reply' })).not.toBeInTheDocument())
    expect(getTurn).toHaveBeenCalledTimes(1)
  })

  it('sends one retry however often it is pressed', async () => {
    await sendWith(sent(failedTurn()))
    const request = deferred<TurnState>()
    retryTurn.mockReturnValue(request.promise)

    const button = screen.getByRole('button', { name: 'Retry reply' })
    await userEvent.dblClick(button)
    await userEvent.click(button)

    expect(retryTurn).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Retrying…' })).toBeDisabled()
    await act(async () => request.resolve(state(failedTurn({ attemptCount: 2 }))))
    expect(screen.getByRole('button', { name: 'Retry reply' })).toBeEnabled()
  })

  it('re-reads the turn once, and never re-sends, when a retry’s answer is lost', async () => {
    await sendWith(sent(failedTurn()))
    retryTurn.mockRejectedValueOnce(networkError())
    const completed = turn({ status: 'completed', attemptCount: 2, assistantMessageId: reply().id, finishedAt: 'y' })
    getTurn.mockResolvedValueOnce(state(completed, reply()))

    await userEvent.click(screen.getByRole('button', { name: 'Retry reply' }))

    expect(await screen.findByText('A considered reply')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('We could not confirm the retry.')
    expect(retryTurn).toHaveBeenCalledTimes(1)
    expect(getTurn).toHaveBeenCalledTimes(1)
  })
})

describe('cancel', () => {
  it('cancels an in-flight turn and says no reply will be added', async () => {
    await sendWith(sent(turn()))
    cancelTurn.mockResolvedValueOnce(state(turn({ status: 'cancelled', finishedAt: 'z' })))

    await userEvent.click(screen.getByRole('button', { name: 'Cancel reply' }))

    expect(cancelTurn).toHaveBeenCalledWith(ID_A, TURN_ID, expect.any(AbortSignal))
    expect(await screen.findByText('The reply was cancelled. Nothing will be added for this message.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel reply' })).not.toBeInTheDocument()
    expect(screen.getByText('Question three')).toBeInTheDocument() // the message itself stays
  })

  it('shows the reply when the turn finished before the cancel landed', async () => {
    await sendWith(sent(turn()))
    cancelTurn.mockRejectedValueOnce(
      http(409, 'turn_state_changed', { details: [{ turn_id: TURN_ID, status: 'completed', attempt_count: 1 }] }),
    )
    getTurn.mockResolvedValueOnce(
      state(turn({ status: 'completed', assistantMessageId: reply().id, finishedAt: 'z' }), reply()),
    )

    await userEvent.click(screen.getByRole('button', { name: 'Cancel reply' }))

    expect(await screen.findByText('A considered reply')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('The reply finished before it could be cancelled.')
    expect(screen.queryByRole('button', { name: 'Cancel reply' })).not.toBeInTheDocument()
  })

  it('keeps the turn and explains when a cancel fails outright', async () => {
    await sendWith(sent(turn()))
    cancelTurn.mockRejectedValueOnce(http(500, 'internal_error'))

    await userEvent.click(screen.getByRole('button', { name: 'Cancel reply' }))

    const mine = bubbleWith('Question three')
    expect(await within(mine).findByRole('alert')).toHaveTextContent('The service is temporarily unavailable.')
    expect(within(mine).getByText('Preparing a reply…')).toBeInTheDocument()
    expect(within(mine).getByRole('button', { name: 'Cancel reply' })).toBeEnabled()
  })

  it('sends one cancel however often it is pressed', async () => {
    await sendWith(sent(turn()))
    const request = deferred<TurnState>()
    cancelTurn.mockReturnValue(request.promise)

    const button = screen.getByRole('button', { name: 'Cancel reply' })
    await userEvent.dblClick(button)
    await userEvent.click(button)

    expect(cancelTurn).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Cancelling…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Check again' })).toBeDisabled()
    await act(async () => request.resolve(state(turn({ status: 'cancelled', finishedAt: 'z' }))))
    expect(screen.getByText('The reply was cancelled. Nothing will be added for this message.')).toBeInTheDocument()
  })

  it('checks again on request and shows the result', async () => {
    await sendWith(sent(turn()))
    getTurn.mockResolvedValueOnce(state(failedTurn({ errorCode: 'worker_lost' })))

    await userEvent.click(screen.getByRole('button', { name: 'Check again' }))

    expect(getTurn).toHaveBeenCalledWith(ID_A, TURN_ID, expect.any(AbortSignal))
    expect(await screen.findByText('The reply could not be prepared.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry reply' })).toBeEnabled()
  })
})

describe('conflicts', () => {
  it('shows the blocking turn on an active-turn conflict and sends nothing more', async () => {
    await openChat([message(1), message(2), message(3, { content: 'Earlier question' })])
    sendMessage.mockRejectedValueOnce(
      http(409, 'turn_in_progress', { details: [{ turn_id: TURN_ID, status: 'processing', attempt_count: 1 }] }),
    )
    getTurn.mockResolvedValueOnce(state(turn()))

    await userEvent.type(input(), 'Next question{Enter}')

    expect(await screen.findByText(/A reply to an earlier message is still being prepared/)).toBeInTheDocument()
    const earlier = bubbleWith('Earlier question')
    expect(await within(earlier).findByText('Preparing a reply…')).toBeInTheDocument()
    expect(within(earlier).getByRole('button', { name: 'Cancel reply' })).toBeInTheDocument()
    expect(getTurn).toHaveBeenCalledWith(ID_A, TURN_ID, expect.any(AbortSignal))
    expect(listMessages.mock.calls.length).toBeGreaterThanOrEqual(2) // newest messages reloaded
    expect(sendMessage).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Next question')).toBeInTheDocument() // the refused message is kept
  })

  it('treats a duplicate as stored, shows one copy and its turn', async () => {
    await openChat()
    const stored = message(3, { content: 'Twice?' })
    sendMessage.mockRejectedValueOnce(
      http(409, 'duplicate_message', {
        details: [{ message_id: stored.id, assistant_message_id: null, turn_id: TURN_ID, turn_status: 'failed' }],
      }),
    )
    getConversation.mockResolvedValue(conversation({ messageCount: 3 }))
    listMessages.mockResolvedValue(page([message(1), message(2), stored], 3))
    getTurn.mockResolvedValueOnce(state(failedTurn()))

    await userEvent.type(input(), 'Twice?{Enter}')

    const mine = await waitFor(() => bubbleWith('Twice?'))
    expect(await within(mine).findByRole('button', { name: 'Retry reply' })).toBeInTheDocument()
    expect(screen.getAllByText('Twice?')).toHaveLength(1)
    expect(screen.queryByText(/Not sent|Not confirmed/)).not.toBeInTheDocument()
  })

  it('handles replies being off: the message stays, Retry goes, the note appears', async () => {
    await sendWith(sent(failedTurn()))
    retryTurn.mockRejectedValueOnce(http(409, 'assistant_disabled'))
    getTurn.mockResolvedValueOnce(state(failedTurn()))

    await userEvent.click(screen.getByRole('button', { name: 'Retry reply' }))

    const mine = bubbleWith('Question three')
    expect(await within(mine).findByRole('alert')).toHaveTextContent('Replies are not available at the moment.')
    await waitFor(() => expect(within(mine).queryByRole('button', { name: 'Retry reply' })).not.toBeInTheDocument())
    expect(screen.getByText('Your messages are saved. Replies are not available at the moment.')).toBeInTheDocument()
    expect(screen.queryByText(/Preparing|Waiting for/)).not.toBeInTheDocument()
  })

  it('never shows a turn or a processing state when sends come back without one', async () => {
    await sendWith(sent(null))

    expect(screen.getByText('Your messages are saved. Replies are not available at the moment.')).toBeInTheDocument()
    expect(within(bubbleWith('Question three')).queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByText(/Preparing|Waiting for|cancelled/)).not.toBeInTheDocument()
  })

  it('shows the wait from Retry-After when a send is rate limited, or a safe fallback without it', async () => {
    await openChat()
    sendMessage
      .mockRejectedValueOnce(http(429, 'rate_limited', { retryAfterSeconds: 12 }))
      .mockRejectedValueOnce(http(429, 'rate_limited'))

    await userEvent.type(input(), 'Fast one{Enter}')
    expect(await screen.findByText(/Please wait 12 seconds and try again/)).toBeInTheDocument()

    await userEvent.type(input(), 'Fast two{Enter}')
    expect(await screen.findByText(/Please wait a minute and try again/)).toBeInTheDocument()
    expect(sendMessage).toHaveBeenCalledTimes(2)
    noInternals()
  })

  it('shows the wait from Retry-After when a retry is rate limited', async () => {
    await sendWith(sent(failedTurn()))
    retryTurn.mockRejectedValueOnce(http(429, 'rate_limited', { retryAfterSeconds: 7 }))

    await userEvent.click(screen.getByRole('button', { name: 'Retry reply' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Please wait 7 seconds and try again.')
    expect(retryTurn).toHaveBeenCalledTimes(1)
  })
})

describe('state boundaries', () => {
  it('keeps turn state to its conversation and drops late answers after switching', async () => {
    listConversations.mockResolvedValue(page([conversation(), conversation({ id: ID_B, title: 'Evening notes' })], 2, 1, 20))
    getConversation.mockImplementation(async (id) =>
      id === ID_B ? conversation({ id: ID_B, title: 'Evening notes' }) : conversation({ messageCount: 3 }),
    )
    listMessages.mockImplementation(async (id) =>
      page(id === ID_B ? [message(1, { conversationId: ID_B, content: 'B message' })] : [message(1), message(2)]),
    )
    const router = renderChat()
    await screen.findByRole('heading', { level: 1, name: 'Morning reflections' })
    sendMessage.mockResolvedValueOnce(sent(turn()))
    await userEvent.type(input(), 'Question three{Enter}')
    await screen.findByText('Preparing a reply…')
    const late = deferred<TurnState>()
    getTurn.mockReturnValueOnce(late.promise)
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }))
    const signal = getTurn.mock.calls[0]![2]!

    await act(async () => router.navigate(`/conversations/${ID_B}`))
    await screen.findByRole('heading', { level: 1, name: 'Evening notes' })

    expect(signal.aborted).toBe(true) // the old screen's requests were abandoned
    await act(async () => late.resolve(state(failedTurn())))
    expect(screen.queryByText(/Preparing|took too long|Retry reply/)).not.toBeInTheDocument()

    // Reopening A starts clean: history from the server, no leftover turn state from before.
    await act(async () => router.navigate(`/conversations/${ID_A}`))
    await screen.findByRole('heading', { level: 1, name: 'Morning reflections' })
    expect(screen.queryByText(/Preparing|took too long|Retry reply/)).not.toBeInTheDocument()
  })

  it('shows a turn only under the message it answers', async () => {
    await openChat([message(1, { content: 'First question' }), message(2), message(3, { content: 'Second question' })])
    sendMessage.mockRejectedValueOnce(
      http(409, 'turn_in_progress', { details: [{ turn_id: TURN_ID, status: 'failed', attempt_count: 1 }] }),
    )
    // The backend says the turn answers message 1, not the newest message.
    getTurn.mockResolvedValueOnce(state(failedTurn({ userMessageId: message(1).id })))

    await userEvent.type(input(), 'Third{Enter}')

    const first = bubbleWith('First question')
    expect(await within(first).findByText('The reply took too long to prepare.')).toBeInTheDocument()
    expect(within(bubbleWith('Second question')).queryByText(/reply/i)).not.toBeInTheDocument()
  })

  it('shows nothing for a turn whose message is not in the loaded history', async () => {
    await openChat()
    sendMessage.mockRejectedValueOnce(
      http(409, 'turn_in_progress', { details: [{ turn_id: OTHER_TURN_ID, status: 'processing', attempt_count: 1 }] }),
    )
    getTurn.mockResolvedValueOnce(state(turn({ id: OTHER_TURN_ID, userMessageId: message(99).id })))

    await userEvent.type(input(), 'Anyone?{Enter}')

    await waitFor(() => expect(getTurn).toHaveBeenCalled())
    await screen.findByText(/A reply to an earlier message is still being prepared/)
    expect(screen.queryByText('Preparing a reply…')).not.toBeInTheDocument()
  })
})

describe('stale responses (useTurns)', () => {
  function setup() {
    const onReply = vi.fn()
    const hook = renderHook(() =>
      useTurns({ conversationId: ID_A, onReply, onRepliesUnavailable: vi.fn(), onGone: vi.fn() }),
    )
    return { hook, onReply }
  }

  it('never lets an older read overwrite a newer turn state', async () => {
    const { hook, onReply } = setup()
    act(() => hook.result.current.track(turn()))
    const slow = deferred<TurnState>()
    getTurn.mockReturnValueOnce(slow.promise)

    act(() => hook.result.current.refresh(TURN_ID))
    // A newer answer for the same turn arrives first (e.g. a send result naming it).
    const completed = turn({ status: 'completed', assistantMessageId: reply().id, finishedAt: 'z' })
    act(() => hook.result.current.track(completed))
    await act(async () => slow.resolve(state(turn())))

    expect(hook.result.current.byMessage[message(3).id]!.turn.status).toBe('completed')
    expect(onReply).not.toHaveBeenCalled()
  })

  it('ignores answers that arrive after the screen is gone', async () => {
    const { hook, onReply } = setup()
    act(() => hook.result.current.track(failedTurn()))
    const slow = deferred<TurnState>()
    retryTurn.mockReturnValueOnce(slow.promise)

    act(() => hook.result.current.retry(TURN_ID))
    const signal = retryTurn.mock.calls[0]![2]!
    hook.unmount()
    await act(async () => slow.resolve(state(turn({ status: 'completed' }), reply())))

    expect(signal.aborted).toBe(true)
    expect(onReply).not.toHaveBeenCalled()
  })

  it('refuses actions the turn does not allow without calling the backend', () => {
    const { hook } = setup()
    act(() => hook.result.current.track(turn({ status: 'completed', assistantMessageId: reply().id })))

    act(() => {
      hook.result.current.retry(TURN_ID)
      hook.result.current.cancel(TURN_ID)
    })

    expect(retryTurn).not.toHaveBeenCalled()
    expect(cancelTurn).not.toHaveBeenCalled()
  })
})
