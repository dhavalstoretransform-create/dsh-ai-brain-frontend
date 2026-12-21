import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { authenticated } from '@/test/auth-fixtures'
import { AuthProvider } from '../AuthProvider'
import type { AuthState } from '../types'
import { ProtectedRoute } from './ProtectedRoute'

function LoginProbe() {
  const location = useLocation()
  return <p>Login page {JSON.stringify(location.state)}</p>
}

function renderAt(state: AuthState, permissions?: string[]) {
  render(
    <AuthProvider initialState={state}>
      <MemoryRouter initialEntries={['/admin']}>
        <Routes>
          <Route path="/login" element={<LoginProbe />} />
          <Route element={<ProtectedRoute permissions={permissions} />}>
            <Route path="/admin" element={<p>Admin area</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  )
}

describe('ProtectedRoute', () => {
  it('shows a loading state while the session is being restored', () => {
    renderAt({ status: 'loading', user: null })
    expect(screen.getByRole('status')).toHaveTextContent('Loading')
  })

  it('redirects anonymous users to login and remembers where they were going', () => {
    renderAt({ status: 'anonymous', user: null })
    expect(screen.getByText(/Login page/)).toHaveTextContent('"from":"/admin"')
  })

  it('passes the expired-session reason to the login page', () => {
    renderAt({ status: 'anonymous', user: null, reason: 'expired' })
    expect(screen.getByText(/Login page/)).toHaveTextContent('"reason":"expired"')
  })

  it('denies users without every required permission', () => {
    renderAt(authenticated({ permissions: ['users.read'] }), ['users.read', 'users.update'])
    expect(screen.getByRole('heading', { name: 'Access denied' })).toBeInTheDocument()
    expect(screen.queryByText('Admin area')).not.toBeInTheDocument()
  })

  it('renders the page for users with the required permissions', () => {
    renderAt(authenticated({ permissions: ['users.read', 'users.update'] }), ['users.read', 'users.update'])
    expect(screen.getByText('Admin area')).toBeInTheDocument()
  })
})
