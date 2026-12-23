import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/services/api-error'
import { makeUser } from '@/test/auth-fixtures'
import { login } from '../api'
import { AuthProvider } from '../AuthProvider'
import type { LoginRedirectState } from '../components/ProtectedRoute'
import { LoginPage } from './LoginPage'

vi.mock('../api', () => ({ login: vi.fn(), logout: vi.fn(), restoreSession: vi.fn(), toAuthUser: vi.fn() }))
const loginMock = vi.mocked(login)

function renderLogin(redirect?: LoginRedirectState) {
  render(
    <AuthProvider initialState={{ status: 'anonymous', user: null, reason: redirect?.reason }}>
      <MemoryRouter initialEntries={[{ pathname: '/login', state: redirect }]}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/" element={<p>Home</p>} />
          <Route path="/profile" element={<p>Profile</p>} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  )
}

async function submit(email: string, password: string) {
  if (email) await userEvent.type(screen.getByLabelText('Email'), email)
  if (password) await userEvent.type(screen.getByLabelText('Password'), password)
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
}

describe('LoginPage', () => {
  it('validates the form before calling the backend', async () => {
    renderLogin()

    await submit('', '')
    expect(screen.getByText('Enter your email address.')).toBeInTheDocument()
    expect(screen.getByText('Enter your password.')).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText('Email'), 'not-an-email')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getByText('Enter a valid email address.')).toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true')
    expect(loginMock).not.toHaveBeenCalled()
  })

  it('shows a generic message for invalid credentials and clears the password', async () => {
    loginMock.mockRejectedValue(
      new ApiError({ kind: 'http', status: 401, code: 'not_authenticated', message: 'Invalid email or password.' }),
    )
    renderLogin()

    await submit('ada@example.com', 'wrong-password')

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password.')
    expect(screen.getByLabelText('Password')).toHaveValue('')
  })

  it('explains rate limiting', async () => {
    loginMock.mockRejectedValue(new ApiError({ kind: 'http', status: 429, code: 'rate_limited', message: 'x' }))
    renderLogin()

    await submit('ada@example.com', 'whatever-password')

    expect(await screen.findByRole('alert')).toHaveTextContent('Too many sign-in attempts')
  })

  it.each([
    [
      'a backend crash, without its internal message',
      new ApiError({ kind: 'http', status: 500, code: 'internal_error', message: 'Traceback: KeyError users.id' }),
      'The service is temporarily unavailable',
    ],
    [
      'an unavailable backend',
      new ApiError({ kind: 'http', status: 503, code: 'service_unavailable', message: 'qdrant down at 10.0.0.4' }),
      'The service is temporarily unavailable',
    ],
    [
      'an unreachable server',
      new ApiError({
        kind: 'network',
        code: 'network_error',
        message: 'Cannot reach the server. Check your connection or try again shortly.',
      }),
      'Cannot reach the server',
    ],
    [
      'a timeout',
      new ApiError({ kind: 'timeout', code: 'timeout', message: 'The server took too long to respond.' }),
      'The server took too long to respond.',
    ],
    [
      'a CSRF rejection',
      new ApiError({ kind: 'http', status: 403, code: 'csrf_rejected', message: 'origin http://x not allowed' }),
      'blocked by a security check',
    ],
    [
      'a disabled account, exactly like a wrong password',
      new ApiError({ kind: 'http', status: 401, code: 'not_authenticated', message: 'Invalid email or password.' }),
      'Invalid email or password.',
    ],
    [
      'an unexpected status',
      new ApiError({ kind: 'http', status: 418, code: 'teapot', message: 'internal detail' }),
      'Sign-in failed. Please try again.',
    ],
    ['a non-API error', new Error('TypeError at chunk-abc.js'), 'Sign-in failed. Please try again.'],
  ])('shows a safe message for %s', async (_case, error, expected) => {
    loginMock.mockRejectedValue(error)
    renderLogin()

    await submit('ada@example.com', 'some-password-1')

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(expected)
    expect(alert.textContent).not.toMatch(/Traceback|qdrant|10\.0\.0|origin http|internal detail|chunk-abc/)
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled()
  })

  it('disables the button while signing in, so one click sends one request', async () => {
    let finish: (user: ReturnType<typeof makeUser>) => void = () => {}
    loginMock.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    renderLogin()

    await submit('ada@example.com', 'correct-password')

    expect(screen.getByRole('button', { name: 'Signing in…' })).toBeDisabled()
    expect(loginMock).toHaveBeenCalledTimes(1)
    finish(makeUser())
    expect(await screen.findByText('Home')).toBeInTheDocument()
  })

  it('signs in and returns to the page the user wanted', async () => {
    loginMock.mockResolvedValue(makeUser())
    renderLogin({ from: '/profile' })

    await submit('ada@example.com', 'correct-password')

    expect(await screen.findByText('Profile')).toBeInTheDocument()
    expect(loginMock).toHaveBeenCalledWith('ada@example.com', 'correct-password')
  })

  it('tells the user when their session expired', () => {
    renderLogin({ reason: 'expired' })

    expect(screen.getByRole('status')).toHaveTextContent('Your session has expired')
  })
})
