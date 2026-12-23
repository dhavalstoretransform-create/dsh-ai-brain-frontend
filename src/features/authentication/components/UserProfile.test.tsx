import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/services/api-error'
import { onSessionEvent, type SessionEvent } from '@/services/auth-session'
import { authenticated, makeUser } from '@/test/auth-fixtures'
import { fetchCurrentUser } from '../api'
import { AuthProvider } from '../AuthProvider'
import { LoginPage } from '../pages/LoginPage'
import { ProtectedRoute } from './ProtectedRoute'
import { UserProfile } from './UserProfile'

vi.mock('../api', () => ({
  fetchCurrentUser: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  restoreSession: vi.fn(),
  toAuthUser: vi.fn(),
}))
vi.mock('@/services/auth-session', () => ({ onSessionEvent: vi.fn() }))

const fetchMock = vi.mocked(fetchCurrentUser)
let emitSessionEvent: (event: SessionEvent) => void = () => {}

beforeEach(() => {
  vi.mocked(onSessionEvent).mockImplementation((listener) => {
    emitSessionEvent = listener
    return () => {}
  })
})

function renderProfile() {
  render(
    <AuthProvider initialState={authenticated({ firstName: 'Cached', lastName: 'Copy' })}>
      <MemoryRouter initialEntries={['/profile']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route element={<ProtectedRoute />}>
            <Route path="/profile" element={<UserProfile />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  )
}

describe('UserProfile', () => {
  it('shows a loading state, then the user as the backend reports them now', async () => {
    let resolve: (user: ReturnType<typeof makeUser>) => void = () => {}
    fetchMock.mockReturnValue(new Promise((r) => (resolve = r)))
    renderProfile()

    expect(screen.getByRole('status')).toHaveTextContent('Loading your profile')

    act(() =>
      resolve(
        makeUser({
          firstName: 'Ada',
          lastName: 'Lovelace',
          roles: ['owner'],
          permissions: ['users.read', 'knowledge.manage'],
          lastLoginAt: '2026-12-01T09:30:00Z',
        }),
      ),
    )

    expect(await screen.findByRole('heading', { name: 'Ada Lovelace' })).toBeInTheDocument()
    expect(screen.queryByText(/Cached/)).not.toBeInTheDocument() // not the copy kept since sign-in
    expect(screen.getByText('Owner')).toBeInTheDocument()
    expect(screen.getByText('users.read')).toBeInTheDocument()
    expect(screen.getByText('knowledge.manage')).toBeInTheDocument()
    expect(screen.queryByText('First sign-in')).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('handles missing optional data', async () => {
    fetchMock.mockResolvedValue(
      makeUser({ firstName: '', lastName: '', roles: [], permissions: [], lastLoginAt: null }),
    )
    renderProfile()

    expect(await screen.findByRole('heading', { name: 'ada@example.com' })).toBeInTheDocument()
    expect(screen.getAllByText('None')).toHaveLength(2)
    expect(screen.getByText('First sign-in')).toBeInTheDocument()
  })

  it('shows an error without backend details and recovers on retry', async () => {
    fetchMock
      .mockRejectedValueOnce(
        new ApiError({ kind: 'http', status: 500, code: 'internal_error', message: 'psycopg OperationalError at db-7' }),
      )
      .mockResolvedValueOnce(makeUser({ firstName: 'Ada', lastName: 'Lovelace' }))
    renderProfile()

    expect(await screen.findByRole('alert')).toHaveTextContent('Your profile could not be loaded')
    expect(screen.queryByText(/psycopg/)).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await screen.findByRole('heading', { name: 'Ada Lovelace' })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('explains a lost connection', async () => {
    fetchMock.mockRejectedValue(
      new ApiError({
        kind: 'network',
        code: 'network_error',
        message: 'Cannot reach the server. Check your connection or try again shortly.',
      }),
    )
    renderProfile()

    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the server')
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
  })

  it('sends the user to sign in when the session expires while viewing the profile', async () => {
    fetchMock.mockResolvedValue(makeUser({ firstName: 'Ada', lastName: 'Lovelace' }))
    renderProfile()
    await screen.findByRole('heading', { name: 'Ada Lovelace' })

    act(() => emitSessionEvent({ type: 'expired' }))

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Your session has expired')
    expect(screen.queryByText('Ada Lovelace')).not.toBeInTheDocument()
  })

  it('stops loading quietly when the request is cancelled', async () => {
    fetchMock.mockRejectedValue(new ApiError({ kind: 'cancelled', code: 'cancelled', message: 'x' }))
    renderProfile()

    await act(async () => {})

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
