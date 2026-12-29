import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext, type AuthContextValue } from '@/features/authentication/auth-context'
import { AuthProvider } from '@/features/authentication/AuthProvider'
import { ProtectedRoute } from '@/features/authentication/components/ProtectedRoute'
import { ApiError } from '@/services/api-error'
import { authenticated } from '@/test/auth-fixtures'
import * as api from '../api'
import { REPLIES_UNAVAILABLE_TEXT } from '../components/CapabilitiesNotice'
import { useCapabilities } from '../hooks/useCapabilities'
import type { Conversation, ConversationCapabilities, Message, Page, SendMessageResult, Turn } from '../types'
import { ConversationDetailPage } from './ConversationDetailPage'
import { ConversationIndexPage } from './ConversationIndexPage'
import { ConversationsPage } from './ConversationsPage'

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>()
  return {
    ...actual,
    getCapabilities: vi.fn(),
    listConversations: vi.fn(),
    createConversation: vi.fn(),
    getConversation: vi.fn(),
    listMessages: vi.fn(),
    sendMessage: vi.fn(),
    getLatestTurn: vi.fn(),
    retryTurn: vi.fn(),
    getTurn: vi.fn(),
  }
})

const getCapabilities = vi.mocked(api.getCapabilities)
const listConversations = vi.mocked(api.listConversations)
const createConversation = vi.mocked(api.createConversation)
const getConversation = vi.mocked(api.getConversation)
const listMessages = vi.mocked(api.listMessages)
const sendMessage = vi.mocked(api.sendMessage)
const getLatestTurn = vi.mocked(api.getLatestTurn)
const retryTurn = vi.mocked(api.retryTurn)
const getTurn = vi.mocked(api.getTurn)

const ID_A = '0b9d6f3c-2a4e-4c1b-9f7a-1d2e3f4a5b6c'
const ID_B = '5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b'
const SECRET = 'BACKEND SECRET TEXT'
const OFF: ConversationCapabilities = { assistantReplies: false, messageMaxChars: 4000 }
const ON: ConversationCapabilities = { assistantReplies: true, messageMaxChars: 4000 }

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
    id: 'aaaaaaaa-0000-4000-8000-00000000000a',
    conversationId: ID_A,
    userMessageId: message(3).id,
    assistantMessageId: message(4).id,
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

function stored(content: string, extra: Partial<SendMessageResult> = {}): SendMessageResult {
  return { userMessage: message(3, { role: 'user', content }), assistantMessage: null, turn: null, ...extra }
}

function page<T>(items: T[], total = items.length, pageNumber = 1, pageSize = 50): Page<T> {
  return { items, total, page: pageNumber, pageSize }
}

function http(status: number, code: string) {
  return new ApiError({ kind: 'http', status, code, message: SECRET, requestId: 'req-1' })
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function renderApp(path = `/conversations/${ID_A}`) {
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
  const view = render(
    <AuthProvider initialState={authenticated({ permissions: ['conversations.use'] })}>
      <RouterProvider router={router} />
    </AuthProvider>,
  )
  return { router, unmount: view.unmount }
}

const input = () => screen.getByRole('textbox', { name: 'Message' })
const sendButton = () => screen.getByRole('button', { name: 'Send message' })
const bubbles = () => within(screen.getByRole('log', { name: 'Messages' })).getAllByRole('article')
const OLD_NOTE = 'Your messages are saved. Replies are not available at the moment.'

async function openA(capabilities: ConversationCapabilities | Promise<ConversationCapabilities> = OFF) {
  getCapabilities.mockImplementation(() => Promise.resolve(capabilities))
  const rendered = renderApp()
  await screen.findByRole('heading', { level: 1, name: 'Morning reflections' })
  return rendered
}

function noInternals() {
  const text = document.body.textContent ?? ''
  expect(text).not.toContain(SECRET)
  expect(text).not.toMatch(/CONVERSATION_|assistant_replies|message_max_chars|invalid_response/)
}

beforeEach(() => {
  listConversations.mockResolvedValue(page([conversation(), conversation({ id: ID_B, title: 'Evening notes' })], 2, 1, 20))
  getConversation.mockImplementation(async (id) =>
    id === ID_B ? conversation({ id: ID_B, title: 'Evening notes', messageCount: 0 }) : conversation(),
  )
  listMessages.mockResolvedValue(page([message(1), message(2)]))
  getLatestTurn.mockResolvedValue(null)
})

describe('assistant availability', () => {
  it('says replies are unavailable as soon as the conversation opens, before any send', async () => {
    await openA(OFF)

    expect(await screen.findByRole('note')).toHaveTextContent(REPLIES_UNAVAILABLE_TEXT)
    expect(sendMessage).not.toHaveBeenCalled()
    expect(input()).toBeEnabled()
    expect(screen.queryByText(OLD_NOTE)).not.toBeInTheDocument() // one notice, not two
    noInternals()
  })

  it('shows no unavailable notice when replies are on', async () => {
    await openA(ON)

    await waitFor(() => expect(screen.queryByText('Checking whether assistant replies are available')).toBeNull())
    expect(getCapabilities).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(REPLIES_UNAVAILABLE_TEXT)).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('still trusts the send result when replies are on but a send gets no turn', async () => {
    await openA(ON)
    sendMessage.mockResolvedValueOnce(stored('Hello'))
    getCapabilities.mockResolvedValue(ON) // configuration unchanged as far as capabilities know

    await userEvent.type(input(), 'Hello{Enter}')

    expect(await screen.findByText(OLD_NOTE)).toBeInTheDocument()
    expect(bubbles().filter((bubble) => bubble.getAttribute('aria-label') === 'Assistant')).toHaveLength(1)
  })

  it('sends normally while replies are off, with no fake reply or processing state', async () => {
    await openA(OFF)
    await screen.findByRole('note')
    sendMessage.mockResolvedValueOnce(stored('Only saved'))

    await userEvent.type(input(), 'Only saved{Enter}')

    expect(sendMessage).toHaveBeenCalledWith(ID_A, { content: 'Only saved', clientMessageId: expect.any(String) })
    await waitFor(() => expect(within(bubbles().at(-1)!).getByText('Only saved')).toBeInTheDocument())
    expect(bubbles().map((bubble) => bubble.getAttribute('aria-label'))).toEqual(['You', 'Assistant', 'You'])
    expect(screen.queryByText(/Preparing a reply|Waiting for the reply/)).not.toBeInTheDocument()
    expect(screen.getByRole('note')).toHaveTextContent(REPLIES_UNAVAILABLE_TEXT)
    expect(screen.queryByText(OLD_NOTE)).not.toBeInTheDocument()
    expect(input()).toBeEnabled()
  })

  it('shows the notice in a new conversation before its first message', async () => {
    listConversations.mockResolvedValue(page([]))
    createConversation.mockResolvedValue(conversation({ messageCount: 0, title: null }))
    getConversation.mockResolvedValue(conversation({ messageCount: 0, title: null }))
    getCapabilities.mockResolvedValue(OFF)
    renderApp('/conversations')

    await userEvent.click(await screen.findByRole('button', { name: 'Start a conversation' }))

    expect(await screen.findByText('No messages yet. Write the first one below.')).toBeInTheDocument()
    expect(await screen.findByRole('note')).toHaveTextContent(REPLIES_UNAVAILABLE_TEXT)
    expect(sendMessage).not.toHaveBeenCalled()
    expect(getCapabilities).toHaveBeenCalledTimes(1) // the index and the new conversation share one answer
  })

  it('shows the notice again after a browser reload of an existing conversation', async () => {
    const first = await openA(OFF)
    await screen.findByRole('note')
    first.unmount()

    renderApp()
    expect(await screen.findByRole('note')).toHaveTextContent(REPLIES_UNAVAILABLE_TEXT)
    expect(getCapabilities).toHaveBeenCalledTimes(2) // a reload starts a new app
  })
})

describe('message length from capabilities', () => {
  it('counts against the backend’s limit', async () => {
    await openA({ assistantReplies: false, messageMaxChars: 100 })
    await screen.findByRole('note')

    fireEvent.change(input(), { target: { value: 'x'.repeat(89) } })
    expect(screen.queryByText(/\/ 100/)).not.toBeInTheDocument() // under 90 %: no counter yet

    fireEvent.change(input(), { target: { value: 'x'.repeat(91) } })
    expect(screen.getByText('91 / 100')).toBeInTheDocument()
    expect(sendButton()).toBeEnabled()
  })

  it('validates and blocks an over-limit message with the backend’s limit', async () => {
    await openA({ assistantReplies: false, messageMaxChars: 100 })
    await screen.findByRole('note')

    fireEvent.change(input(), { target: { value: 'x'.repeat(101) } })

    expect(screen.getByRole('alert')).toHaveTextContent('This message is 1 character too long. The limit is 100.')
    expect(input()).toHaveAttribute('aria-invalid', 'true')
    expect(sendButton()).toBeDisabled()
    await userEvent.type(input(), '{Enter}')
    expect(sendMessage).not.toHaveBeenCalled()
  })

  it('counts the trimmed text, as the backend does', async () => {
    await openA({ assistantReplies: false, messageMaxChars: 100 })
    await screen.findByRole('note')

    fireEvent.change(input(), { target: { value: `   ${'x'.repeat(100)}   ` } })

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(sendButton()).toBeEnabled()
  })

  it('allows longer messages only when the backend says so', async () => {
    await openA({ assistantReplies: false, messageMaxChars: 6000 })
    await screen.findByRole('note')
    sendMessage.mockResolvedValueOnce(stored('y'.repeat(5000)))

    fireEvent.change(input(), { target: { value: 'y'.repeat(5000) } })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await userEvent.click(sendButton())

    expect(sendMessage).toHaveBeenCalledTimes(1)
  })

  it('keeps refusing control characters whatever the limit', async () => {
    await openA({ assistantReplies: false, messageMaxChars: 6000 })
    await screen.findByRole('note')

    fireEvent.change(input(), { target: { value: 'bad\u0007bell' } })

    expect(screen.getByRole('alert')).toHaveTextContent('This message contains characters that cannot be sent.')
    expect(sendButton()).toBeDisabled()
  })

  it('applies the new limit to a draft already typed when capabilities arrive', async () => {
    const answer = deferred<ConversationCapabilities>()
    await openA(answer.promise)
    fireEvent.change(input(), { target: { value: 'x'.repeat(150) } })
    expect(sendButton()).toBeEnabled() // the fallback (4000) applies while unknown

    await act(async () => answer.resolve({ assistantReplies: false, messageMaxChars: 100 }))

    expect(screen.getByRole('alert')).toHaveTextContent('50 characters too long. The limit is 100.')
    expect(sendButton()).toBeDisabled()
  })
})

describe('loading and failures', () => {
  it('announces the check while loading and says nothing about replies yet', async () => {
    const answer = deferred<ConversationCapabilities>()
    await openA(answer.promise)

    expect(screen.getByText('Checking whether assistant replies are available')).toBeInTheDocument()
    expect(screen.queryByText(REPLIES_UNAVAILABLE_TEXT)).not.toBeInTheDocument()
    expect(input()).toBeEnabled()

    await act(async () => answer.resolve(OFF))
    expect(screen.getByRole('note')).toHaveTextContent(REPLIES_UNAVAILABLE_TEXT)
    expect(screen.queryByText('Checking whether assistant replies are available')).not.toBeInTheDocument()
  })

  it('explains a network failure, keeps sending possible, and recovers on Try again', async () => {
    getCapabilities
      .mockRejectedValueOnce(new ApiError({ kind: 'network', code: 'network_error', message: 'x' }))
      .mockResolvedValueOnce(OFF)
    renderApp()

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(
      'We could not check whether assistant replies are available. Check your connection. You can still send messages.',
    )
    // Unknown is not "available": no claim either way, and the composer still works with the fallback.
    expect(screen.queryByText(REPLIES_UNAVAILABLE_TEXT)).not.toBeInTheDocument()
    fireEvent.change(input(), { target: { value: 'x'.repeat(4001) } })
    expect(screen.getByText(/1 character too long\. The limit is 4,000\./)).toBeInTheDocument()
    fireEvent.change(input(), { target: { value: 'fine' } })
    expect(sendButton()).toBeEnabled()

    await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('note')).toHaveTextContent(REPLIES_UNAVAILABLE_TEXT)
    expect(getCapabilities).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['an ended session (401)', http(401, 'not_authenticated'), 'Your session has ended. Please sign in again.', false],
    ['access denied (403)', http(403, 'permission_denied'), 'Your account cannot use conversations.', true],
    ['a server error (500)', http(500, 'internal_error'), 'We could not check whether assistant replies are available. You can still send messages.', true],
    [
      'an invalid response',
      new ApiError({ kind: 'unknown', code: 'invalid_response', message: SECRET }),
      'We could not check whether assistant replies are available. You can still send messages.',
      true,
    ],
  ])('explains %s in its own words', async (_label, error, text, offersTryAgain) => {
    getCapabilities.mockRejectedValue(error)
    renderApp()

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(text)
    expect(within(alert).queryByRole('button', { name: 'Try again' }) !== null).toBe(offersTryAgain)
    expect(screen.queryByText(REPLIES_UNAVAILABLE_TEXT)).not.toBeInTheDocument()
    noInternals()
  })
})

describe('caching and refresh', () => {
  it('asks once for the whole conversations area, across switching conversations', async () => {
    const { router } = await openA(OFF)
    await screen.findByRole('note')

    await act(async () => router.navigate(`/conversations/${ID_B}`))
    await screen.findByRole('heading', { level: 1, name: 'Evening notes' })
    expect(screen.getByRole('note')).toHaveTextContent(REPLIES_UNAVAILABLE_TEXT)
    await act(async () => router.navigate('/conversations'))
    await act(async () => router.navigate(`/conversations/${ID_A}`))
    await screen.findByRole('heading', { level: 1, name: 'Morning reflections' })

    expect(screen.getByRole('note')).toHaveTextContent(REPLIES_UNAVAILABLE_TEXT)
    expect(getCapabilities).toHaveBeenCalledTimes(1)
  })

  it('asks again when a send shows replies were switched on, and drops the notice', async () => {
    await openA(OFF)
    await screen.findByRole('note')
    const reply = message(4, { content: 'A real reply' })
    sendMessage.mockResolvedValueOnce(stored('Hello', { assistantMessage: reply, turn: turn() }))
    getCapabilities.mockResolvedValue(ON)

    await userEvent.type(input(), 'Hello{Enter}')

    expect(await screen.findByText('A real reply')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('note')).not.toBeInTheDocument())
    expect(getCapabilities).toHaveBeenCalledTimes(2)
  })

  it('asks again when a send shows replies were switched off', async () => {
    await openA(ON)
    sendMessage.mockResolvedValueOnce(stored('Hello'))
    getCapabilities.mockResolvedValue(OFF)

    await userEvent.type(input(), 'Hello{Enter}')

    expect(await screen.findByRole('note')).toHaveTextContent(REPLIES_UNAVAILABLE_TEXT)
    expect(getCapabilities).toHaveBeenCalledTimes(2)
    expect(screen.queryByText(OLD_NOTE)).not.toBeInTheDocument()
  })

  it('does not ask again when sends agree with capabilities', async () => {
    await openA(OFF)
    await screen.findByRole('note')
    sendMessage.mockResolvedValueOnce(stored('One'))

    await userEvent.type(input(), 'One{Enter}')
    await screen.findByText('One')

    expect(getCapabilities).toHaveBeenCalledTimes(1)
  })
})

describe('after a 403 on a send or reply action', () => {
  const FORBIDDEN_TEXT = 'Your account cannot use conversations.'
  const failedTurn = () =>
    turn({ status: 'failed', assistantMessageId: null, errorCode: 'provider_timeout', retryable: true, finishedAt: 'x' })

  it('asks for capabilities again and stops saying messaging is available when the backend refuses', async () => {
    await openA(OFF)
    await screen.findByRole('note')
    sendMessage.mockRejectedValueOnce(http(403, 'permission_denied'))
    getCapabilities.mockRejectedValue(http(403, 'permission_denied'))

    await userEvent.type(input(), 'After demotion{Enter}')

    await waitFor(() => expect(screen.queryByText(REPLIES_UNAVAILABLE_TEXT)).not.toBeInTheDocument())
    expect(getCapabilities).toHaveBeenCalledTimes(2)
    // One alert (on the message); the notice says the same politely instead of a second alert.
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.getByRole('alert')).toHaveTextContent(FORBIDDEN_TEXT)
    const status = screen.getAllByRole('status').find((element) => element.textContent?.includes(FORBIDDEN_TEXT))
    expect(status).toBeDefined()
    expect(screen.getByText('After demotion')).toBeInTheDocument() // the message stays, not sent
    noInternals()
  })

  it('keeps the notice when the backend still answers capabilities (it decides, not the screen)', async () => {
    await openA(OFF)
    await screen.findByRole('note')
    sendMessage.mockRejectedValueOnce(http(403, 'permission_denied'))
    getCapabilities.mockResolvedValue(OFF)

    await userEvent.type(input(), 'One{Enter}')

    await waitFor(() => expect(getCapabilities).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.getByRole('note')).toHaveTextContent(REPLIES_UNAVAILABLE_TEXT))
  })

  it('does not ask again for a send that failed for another reason', async () => {
    await openA(OFF)
    await screen.findByRole('note')
    sendMessage.mockRejectedValueOnce(http(500, 'internal_error'))

    await userEvent.type(input(), 'One{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent('temporarily unavailable')
    expect(getCapabilities).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('note')).toHaveTextContent(REPLIES_UNAVAILABLE_TEXT)
  })

  it('asks again after a 403 on Retry', async () => {
    await openA(ON)
    sendMessage.mockResolvedValueOnce(stored('Question', { turn: failedTurn() }))
    await userEvent.type(input(), 'Question{Enter}')
    retryTurn.mockRejectedValueOnce(http(403, 'permission_denied'))
    getCapabilities.mockRejectedValue(http(403, 'permission_denied'))

    await userEvent.click(await screen.findByRole('button', { name: 'Retry reply' }))

    await waitFor(() => expect(getCapabilities).toHaveBeenCalledTimes(2))
    expect(await screen.findByRole('alert')).toHaveTextContent(FORBIDDEN_TEXT)
    expect(screen.getAllByRole('alert')).toHaveLength(1)
  })

  it('asks again after a 403 on Check again', async () => {
    await openA(ON)
    sendMessage.mockResolvedValueOnce(stored('Question', { turn: turn({ status: 'processing', assistantMessageId: null, finishedAt: null }) }))
    await userEvent.type(input(), 'Question{Enter}')
    getTurn.mockRejectedValueOnce(http(403, 'permission_denied'))
    getCapabilities.mockRejectedValue(http(403, 'permission_denied'))

    await userEvent.click(await screen.findByRole('button', { name: 'Check again' }))

    await waitFor(() => expect(getCapabilities).toHaveBeenCalledTimes(2))
    expect(screen.queryByText(REPLIES_UNAVAILABLE_TEXT)).not.toBeInTheDocument()
  })
})

describe('useCapabilities', () => {
  function authValue(userId: string): AuthContextValue {
    const state = authenticated({ permissions: ['conversations.use'] })
    if (state.status !== 'authenticated') throw new Error('fixture')
    return {
      state: { ...state, user: { ...state.user, id: userId } },
      signIn: vi.fn(),
      signOut: vi.fn(),
      hasPermission: () => true,
    }
  }

  function setup(userId = 'user-1') {
    let value = authValue(userId)
    const wrapper = ({ children }: { children: ReactNode }) => <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
    const hook = renderHook(() => useCapabilities(), { wrapper })
    return {
      hook,
      switchUser(next: string) {
        value = authValue(next)
        hook.rerender()
      },
    }
  }

  it('distinguishes unknown, unavailable and available, with the fallback limit only while unknown', async () => {
    const answer = deferred<ConversationCapabilities>()
    getCapabilities.mockReturnValueOnce(answer.promise)
    const { hook } = setup()

    expect(hook.result.current).toMatchObject({ availability: 'unknown', loading: true, maxChars: api.FALLBACK_MESSAGE_MAX_CHARS })
    await act(async () => answer.resolve({ assistantReplies: true, messageMaxChars: 1200 }))
    expect(hook.result.current).toMatchObject({ availability: 'available', loading: false, maxChars: 1200 })
  })

  it('ignores a refresh while one is running, and keeps the known answer if a refresh fails', async () => {
    getCapabilities.mockResolvedValueOnce(OFF)
    const { hook } = setup()
    await waitFor(() => expect(hook.result.current.availability).toBe('unavailable'))

    const slow = deferred<ConversationCapabilities>()
    getCapabilities.mockReturnValueOnce(slow.promise)
    act(() => hook.result.current.refresh())
    act(() => hook.result.current.refresh())
    expect(getCapabilities).toHaveBeenCalledTimes(2)

    await act(async () => slow.resolve(ON))
    expect(hook.result.current.availability).toBe('available')

    getCapabilities.mockRejectedValueOnce(http(500, 'internal_error'))
    await act(async () => hook.result.current.refresh())
    expect(hook.result.current).toMatchObject({ availability: 'available', error: null, loading: false })
  })

  it.each([
    ['403', http(403, 'permission_denied'), 'unknown'],
    ['401', http(401, 'not_authenticated'), 'unknown'],
    ['a network failure', new ApiError({ kind: 'network', code: 'network_error', message: 'x' }), 'unavailable'],
    ['a server error', http(500, 'internal_error'), 'unavailable'],
  ])('a refresh failing with %s leaves availability %s', async (_label, error, expected) => {
    getCapabilities.mockResolvedValueOnce(OFF)
    const { hook } = setup()
    await waitFor(() => expect(hook.result.current.availability).toBe('unavailable'))

    getCapabilities.mockRejectedValueOnce(error)
    await act(async () => hook.result.current.refresh())

    expect(hook.result.current.availability).toBe(expected)
    expect(hook.result.current.loading).toBe(false)
    if (expected === 'unknown') {
      expect(hook.result.current).toMatchObject({ capabilities: null, error, maxChars: api.FALLBACK_MESSAGE_MAX_CHARS })
    } else {
      expect(hook.result.current.error).toBeNull()
    }
  })

  it('asks again for a different user and never shows the previous user’s answer', async () => {
    getCapabilities.mockResolvedValueOnce(OFF)
    const { hook, switchUser } = setup('user-1')
    await waitFor(() => expect(hook.result.current.availability).toBe('unavailable'))

    const second = deferred<ConversationCapabilities>()
    getCapabilities.mockReturnValueOnce(second.promise)
    switchUser('user-2')

    expect(hook.result.current.availability).toBe('unknown')
    await act(async () => second.resolve(ON))
    expect(hook.result.current.availability).toBe('available')
    expect(getCapabilities).toHaveBeenCalledTimes(2)
  })

  it('ignores an answer that arrives after unmount', async () => {
    const late = deferred<ConversationCapabilities>()
    getCapabilities.mockReturnValueOnce(late.promise)
    const { hook } = setup()
    const signal = getCapabilities.mock.calls[0]![0]!
    hook.unmount()

    await act(async () => late.resolve(ON))
    expect(signal.aborted).toBe(true)
  })
})
