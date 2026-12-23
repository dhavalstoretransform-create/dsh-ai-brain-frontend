import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { onSessionEvent, type SessionEvent } from '@/services/auth-session'
import { ApiError } from '@/services/api-error'
import { makeUser, tokenResponse } from '@/test/auth-fixtures'
import { fetchCurrentUser, logout, restoreSession } from './api'
import { useAuth } from './auth-context'
import { AuthProvider } from './AuthProvider'
import { UserProfile } from './components/UserProfile'

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api')>()),
  restoreSession: vi.fn(),
  logout: vi.fn(),
  fetchCurrentUser: vi.fn(),
}))
vi.mock('@/services/auth-session', () => ({ onSessionEvent: vi.fn() }))

let emitSessionEvent: (event: SessionEvent) => void = () => {}

beforeEach(() => {
  vi.mocked(onSessionEvent).mockImplementation((listener) => {
    emitSessionEvent = listener
    return () => {}
  })
})

function StatusProbe() {
  const { state } = useAuth()
  return (
    <p data-testid="auth">
      {state.status}
      {state.status === 'authenticated' ? `:${state.user.email}` : ''}
      {state.status === 'anonymous' && state.reason ? `:${state.reason}` : ''}
    </p>
  )
}

function renderProvider(children = <StatusProbe />) {
  render(
    <AuthProvider>
      <MemoryRouter>{children}</MemoryRouter>
    </AuthProvider>,
  )
}

describe('AuthProvider', () => {
  it('restores the session from the refresh cookie on start', async () => {
    vi.mocked(restoreSession).mockImplementation(async () => {
      emitSessionEvent({ type: 'refreshed', session: tokenResponse('t') })
      return makeUser()
    })

    renderProvider()

    expect(await screen.findByText('authenticated:ada@example.com')).toBeInTheDocument()
  })

  it('becomes anonymous (without an "expired" notice) when there is no session', async () => {
    vi.mocked(restoreSession).mockRejectedValue(
      new ApiError({ kind: 'http', status: 401, code: 'not_authenticated', message: 'x' }),
    )

    renderProvider()

    expect(await screen.findByTestId('auth')).toHaveTextContent(/^anonymous$/)
  })

  it('signs the user out with reason "expired" when the session ends in the background', async () => {
    vi.mocked(restoreSession).mockImplementation(async () => {
      emitSessionEvent({ type: 'refreshed', session: tokenResponse('t') })
      return makeUser()
    })
    renderProvider()
    await screen.findByText('authenticated:ada@example.com')

    act(() => emitSessionEvent({ type: 'expired' }))

    expect(screen.getByTestId('auth')).toHaveTextContent('anonymous:expired')
  })

  it('logs out through the backend and clears the user', async () => {
    vi.mocked(restoreSession).mockImplementation(async () => {
      emitSessionEvent({ type: 'refreshed', session: tokenResponse('t') })
      return makeUser()
    })
    vi.mocked(logout).mockResolvedValue()
    vi.mocked(fetchCurrentUser).mockResolvedValue(makeUser())
    renderProvider(
      <>
        <StatusProbe />
        <UserProfile />
      </>,
    )
    await screen.findByText('Ada Lovelace')

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))

    expect(logout).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('auth')).toHaveTextContent('anonymous:signed_out')
    expect(screen.queryByText('Ada Lovelace')).not.toBeInTheDocument()
  })
})
