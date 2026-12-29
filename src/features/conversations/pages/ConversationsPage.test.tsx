import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppLayout } from '@/components/layout/AppLayout'
import { AuthProvider } from '@/features/authentication/AuthProvider'
import { ProtectedRoute } from '@/features/authentication/components/ProtectedRoute'
import { ApiError } from '@/services/api-error'
import { authenticated } from '@/test/auth-fixtures'
import * as api from '../api'
import type { Conversation, Message, Page } from '../types'
import { ConversationDetailPage } from './ConversationDetailPage'
import { ConversationIndexPage } from './ConversationIndexPage'
import { ConversationsPage } from './ConversationsPage'

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>()
  return {
    ...actual,
    listConversations: vi.fn(),
    createConversation: vi.fn(),
    getConversation: vi.fn(),
    deleteConversation: vi.fn(),
    listMessages: vi.fn(),
    getLatestTurn: vi.fn(),
    getCapabilities: vi.fn(),
  }
})

const listConversations = vi.mocked(api.listConversations)
const createConversation = vi.mocked(api.createConversation)
const getConversation = vi.mocked(api.getConversation)
const deleteConversation = vi.mocked(api.deleteConversation)
const listMessages = vi.mocked(api.listMessages)
const getLatestTurn = vi.mocked(api.getLatestTurn)
const getCapabilities = vi.mocked(api.getCapabilities)

const ID_A = '0b9d6f3c-2a4e-4c1b-9f7a-1d2e3f4a5b6c'
const ID_B = '5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b'
const ID_NEW = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d'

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

function page<T>(items: T[], total = items.length, pageNumber = 1, pageSize = 20): Page<T> {
  return { items, total, page: pageNumber, pageSize }
}

function http(status: number, code: string): ApiError {
  return new ApiError({ kind: 'http', status, code, message: 'BACKEND SECRET TEXT', requestId: 'req-1' })
}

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
  const location = useLocation()
  return <output data-testid="location">{location.pathname}</output>
}

function renderApp(path: string, permissions: string[] = ['knowledge.read', 'conversations.use']) {
  const router = createMemoryRouter(
    [
      {
        element: (
          <>
            <AppLayout />
            <LocationProbe />
          </>
        ),
        children: [
          {
            element: <ProtectedRoute />,
            children: [
              { index: true, element: <p>Dashboard</p> },
              {
                path: 'conversations',
                handle: { fullBleed: true },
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
      },
    ],
    { initialEntries: [path] },
  )
  render(
    <AuthProvider initialState={authenticated({ permissions })}>
      <RouterProvider router={router} />
    </AuthProvider>,
  )
  return router
}

const history = () => screen.getByRole('navigation', { name: 'Conversation history' })
const location = () => screen.getByTestId('location').textContent

beforeEach(() => {
  getCapabilities.mockResolvedValue({ assistantReplies: true, messageMaxChars: 4000 })
  listConversations.mockResolvedValue(page([]))
  listMessages.mockResolvedValue(page([]))
  getLatestTurn.mockResolvedValue(null)
})

describe('conversation list', () => {
  it('shows a loading state, then the conversations with title, activity and size', async () => {
    const list = deferred<Page<Conversation>>()
    listConversations.mockReturnValueOnce(list.promise)
    renderApp('/conversations')

    expect(within(history()).getByRole('status')).toHaveTextContent('Loading conversations')

    await act(async () =>
      list.resolve(page([conversation(), conversation({ id: ID_B, title: null, messageCount: 1, lastMessageAt: null })])),
    )

    const links = within(history()).getAllByRole('link')
    expect(links[0]).toHaveTextContent('Morning reflections')
    expect(links[0]).toHaveTextContent('2 messages')
    expect(links[0]).toHaveAttribute('href', `/conversations/${ID_A}`)
    expect(links[1]).toHaveTextContent('Untitled conversation')
    expect(links[1]).toHaveTextContent('Created')
    expect(links[1]).toHaveTextContent('1 message')
    expect(listConversations).toHaveBeenCalledWith(expect.objectContaining({ page: 1, pageSize: 20 }))
  })

  it('shows the empty state and offers to start a conversation', async () => {
    renderApp('/conversations')

    expect(await within(history()).findByText('No conversations yet.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'No conversations yet' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Start a conversation' })).toBeEnabled()
  })

  it('shows a load error without backend text, and retries', async () => {
    listConversations.mockRejectedValueOnce(
      new ApiError({ kind: 'network', code: 'network_error', message: 'Cannot reach the server.' }),
    )
    renderApp('/conversations')

    const alert = await within(history()).findByRole('alert')
    expect(alert).toHaveTextContent('Cannot connect')
    expect(alert).toHaveTextContent('Cannot reach the server.')

    listConversations.mockResolvedValueOnce(page([conversation()]))
    await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }))

    expect(await within(history()).findByRole('link', { name: /Morning reflections/ })).toBeInTheDocument()
  })

  it('never shows backend error text', async () => {
    listConversations.mockRejectedValueOnce(http(500, 'internal_error'))
    renderApp('/conversations')

    const alert = await within(history()).findByRole('alert')
    expect(alert).toHaveTextContent('Something went wrong')
    expect(alert).toHaveTextContent('Reference: req-1')
    expect(document.body).not.toHaveTextContent('BACKEND SECRET TEXT')
  })

  it('explains a server without conversation endpoints (404 on the list)', async () => {
    listConversations.mockRejectedValueOnce(http(404, 'not_found'))
    renderApp('/conversations')

    const alert = await within(history()).findByRole('alert')
    expect(alert).toHaveTextContent('Conversations are unavailable')
    expect(alert).not.toHaveTextContent('Conversation not found')
  })

  it('loads more pages until all are shown', async () => {
    listConversations
      .mockResolvedValueOnce(page([conversation()], 2))
      .mockResolvedValueOnce(page([conversation({ id: ID_B, title: 'Evening notes' })], 2, 2))
    renderApp('/conversations')

    await userEvent.click(await within(history()).findByRole('button', { name: 'Load more' }))

    expect(await within(history()).findByRole('link', { name: /Evening notes/ })).toBeInTheDocument()
    expect(listConversations).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }))
    expect(within(history()).queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument()
  })

  it('marks the selected conversation', async () => {
    listConversations.mockResolvedValue(page([conversation(), conversation({ id: ID_B, title: 'Evening notes' })]))
    getConversation.mockResolvedValue(conversation())
    renderApp(`/conversations/${ID_A}`)

    const selected = await within(history()).findByRole('link', { name: /Morning reflections/ })
    await waitFor(() => expect(selected).toHaveAttribute('aria-current', 'page'))
    expect(within(history()).getByRole('link', { name: /Evening notes/ })).not.toHaveAttribute('aria-current')
  })
})

describe('creating a conversation', () => {
  it('sends one request however often it is clicked, then opens the new conversation', async () => {
    const created = deferred<Conversation>()
    createConversation.mockReturnValueOnce(created.promise)
    getConversation.mockResolvedValue(conversation({ id: ID_NEW, title: null, messageCount: 0, lastMessageAt: null }))
    renderApp('/conversations')
    await within(history()).findByText('No conversations yet.')

    const button = screen.getByRole('button', { name: 'New conversation' })
    await userEvent.click(button)
    // The sidebar button and the empty state's button share one creation state.
    const busy = screen.getAllByRole('button', { name: 'Creating…' })
    expect(busy).toHaveLength(2)
    for (const button of busy) expect(button).toBeDisabled()
    await userEvent.click(busy[0]!)
    await userEvent.click(busy[1]!)

    await act(async () =>
      created.resolve(conversation({ id: ID_NEW, title: null, messageCount: 0, lastMessageAt: null })),
    )

    expect(createConversation).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(location()).toBe(`/conversations/${ID_NEW}`))
    expect(within(history()).getByRole('link', { name: /Untitled conversation/ })).toHaveAttribute('aria-current', 'page')
    expect(await screen.findByText('No messages yet. Write the first one below.')).toBeInTheDocument()
  })

  it('reports a failed creation with frontend text and stays put', async () => {
    createConversation.mockRejectedValueOnce(http(503, 'service_unavailable'))
    renderApp('/conversations')
    await within(history()).findByText('No conversations yet.')

    await userEvent.click(screen.getByRole('button', { name: 'New conversation' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('The conversation could not be created.')
    expect(alert).toHaveTextContent('temporarily unavailable')
    expect(alert).not.toHaveTextContent('BACKEND SECRET TEXT')
    expect(location()).toBe('/conversations')

    await userEvent.click(within(alert).getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('opening a conversation', () => {
  it('loads the details and the newest page of history', async () => {
    getConversation.mockResolvedValue(conversation({ messageCount: 120 }))
    listMessages.mockResolvedValue(
      page(
        [message(101), message(102, { content: '**Bold** and [a link](javascript:alert(1))' }), message(103, { content: '**not markdown**' })],
        120,
        3,
        50,
      ),
    )
    renderApp(`/conversations/${ID_A}`)

    expect(screen.getByText('Loading conversation')).toHaveAttribute('role', 'status')
    expect(await screen.findByRole('heading', { level: 1, name: 'Morning reflections' })).toBeInTheDocument()
    expect(getConversation).toHaveBeenCalledWith(ID_A, expect.any(AbortSignal))
    expect(listMessages).toHaveBeenCalledWith(ID_A, expect.objectContaining({ page: 3, pageSize: 50 }))

    const messages = within(screen.getByRole('log', { name: 'Messages' })).getAllByRole('article')
    expect(messages.map((item) => item.getAttribute('aria-label'))).toEqual(['You', 'Assistant', 'You'])
    expect(within(messages[1]!).getByText('Bold').tagName).toBe('STRONG')
    expect(within(messages[1]!).queryByRole('link')).not.toBeInTheDocument()
    expect(messages[2]).toHaveTextContent('**not markdown**')
    expect(screen.getByRole('textbox', { name: 'Message' })).toBeInTheDocument()
  })

  it('loads earlier messages on request', async () => {
    getConversation.mockResolvedValue(conversation({ messageCount: 60 }))
    listMessages
      .mockResolvedValueOnce(page([message(51), message(52)], 60, 2, 50))
      .mockResolvedValueOnce(page([message(49), message(50)], 60, 1, 50))
    renderApp(`/conversations/${ID_A}`)

    await userEvent.click(await screen.findByRole('button', { name: 'Load earlier messages' }))

    await waitFor(() =>
      expect(within(screen.getByRole('log', { name: 'Messages' })).getAllByRole('article')).toHaveLength(4),
    )
    expect(listMessages).toHaveBeenLastCalledWith(ID_A, expect.objectContaining({ page: 1 }))
    expect(screen.queryByRole('button', { name: 'Load earlier messages' })).not.toBeInTheDocument()
  })

  it('treats a malformed id as not found without sending any request', async () => {
    renderApp('/conversations/not-a-uuid')

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Conversation not found')
    expect(getConversation).not.toHaveBeenCalled()
    expect(within(alert).getByRole('link', { name: 'Back to conversations' })).toHaveAttribute('href', '/conversations')
  })

  it('shows a 404 as not found and drops it from the list', async () => {
    listConversations.mockResolvedValue(page([conversation()]))
    getConversation.mockRejectedValue(http(404, 'not_found'))
    renderApp(`/conversations/${ID_A}`)

    expect(await screen.findByText('Conversation not found')).toBeInTheDocument()
    await waitFor(() => expect(within(history()).queryByRole('link', { name: /Morning reflections/ })).not.toBeInTheDocument())
    expect(document.body).not.toHaveTextContent('BACKEND SECRET TEXT')
  })

  it('explains a 403 without offering a retry', async () => {
    getConversation.mockRejectedValue(http(403, 'permission_denied'))
    renderApp(`/conversations/${ID_A}`)

    const alert = await screen.findByText('No access to conversations')
    expect(alert.closest('[role="alert"]')).not.toBeNull()
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  })

  it('offers to sign in again after a 401 that could not be refreshed', async () => {
    getConversation.mockRejectedValue(http(401, 'not_authenticated'))
    renderApp(`/conversations/${ID_A}`)

    expect(await screen.findByText('Your session has ended')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Sign in again' })).toHaveAttribute('href', '/login')
  })

  it('retries after a network failure', async () => {
    getConversation
      .mockRejectedValueOnce(new ApiError({ kind: 'timeout', code: 'timeout', message: 'The server took too long to respond.' }))
      .mockResolvedValueOnce(conversation())
    renderApp(`/conversations/${ID_A}`)

    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Morning reflections' })).toBeInTheDocument()
  })
})

describe('deleting a conversation', () => {
  beforeEach(() => {
    listConversations.mockResolvedValue(page([conversation(), conversation({ id: ID_B, title: 'Evening notes' })]))
    getConversation.mockResolvedValue(conversation())
  })

  async function openDialog() {
    renderApp(`/conversations/${ID_A}`)
    await userEvent.click(await screen.findByRole('button', { name: 'Delete conversation' }))
    return screen.getByRole('alertdialog', { name: 'Delete this conversation?' })
  }

  it('asks first, and Cancel changes nothing', async () => {
    const dialog = await openDialog()
    expect(dialog).toHaveTextContent('Morning reflections')
    expect(dialog).toHaveTextContent('cannot be undone')

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(deleteConversation).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Delete conversation' })).toHaveFocus()
  })

  it('deletes once, removes it from the list and returns to the list with a notice', async () => {
    const done = deferred<void>()
    deleteConversation.mockReturnValueOnce(done.promise)
    const dialog = await openDialog()

    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(within(dialog).getByRole('button', { name: 'Deleting…' })).toBeDisabled()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Deleting…' }))
    await act(async () => done.resolve())

    expect(deleteConversation).toHaveBeenCalledTimes(1)
    expect(deleteConversation).toHaveBeenCalledWith(ID_A)
    await waitFor(() => expect(location()).toBe('/conversations'))
    expect(screen.getByText('The conversation was deleted.')).toBeInTheDocument()
    expect(within(history()).queryByRole('link', { name: /Morning reflections/ })).not.toBeInTheDocument()
    expect(within(history()).getByRole('link', { name: /Evening notes/ })).toBeInTheDocument()
  })

  it('treats a 404 as already deleted', async () => {
    deleteConversation.mockRejectedValueOnce(http(404, 'not_found'))
    const dialog = await openDialog()

    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(location()).toBe('/conversations'))
    expect(screen.getByText('That conversation had already been deleted.')).toBeInTheDocument()
    expect(within(history()).queryByRole('link', { name: /Morning reflections/ })).not.toBeInTheDocument()
  })

  it('keeps the dialog open with a frontend message when deleting fails', async () => {
    deleteConversation.mockRejectedValueOnce(http(500, 'internal_error'))
    const dialog = await openDialog()

    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))

    const alert = await within(dialog).findByRole('alert')
    expect(alert).toHaveTextContent('The conversation could not be deleted.')
    expect(alert).not.toHaveTextContent('BACKEND SECRET TEXT')
    expect(within(dialog).getByRole('button', { name: 'Delete' })).toBeEnabled()
    expect(location()).toBe(`/conversations/${ID_A}`)
    expect(within(history()).getByRole('link', { name: /Morning reflections/ })).toBeInTheDocument()
  })
})

describe('access', () => {
  it('shows the Conversations link only to users who can use conversations', async () => {
    renderApp('/')
    expect(screen.getByRole('link', { name: 'Conversations' })).toHaveAttribute('href', '/conversations')
  })

  it('hides the link and blocks the screen for a user without conversations.use (e.g. a coach)', async () => {
    renderApp('/conversations', ['knowledge.read'])

    expect(screen.queryByRole('link', { name: 'Conversations' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Access denied' })).toBeInTheDocument()
    expect(listConversations).not.toHaveBeenCalled()
  })
})
