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
