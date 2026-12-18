import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { AuthProvider } from '../AuthProvider'
import type { AuthState, Role } from '../types'
import { ProtectedRoute } from './ProtectedRoute'

function renderAt(state: AuthState, roles?: Role[]) {
  render(
    <AuthProvider initialState={state}>
      <MemoryRouter initialEntries={['/admin']}>
        <Routes>
          <Route path="/login" element={<p>Login page</p>} />
          <Route element={<ProtectedRoute roles={roles} />}>
            <Route path="/admin" element={<p>Admin area</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  )
}

const user = (roles: Role[]): AuthState => ({ status: 'authenticated', user: { id: '1', name: 'Test', roles } })

describe('ProtectedRoute', () => {
  it('redirects anonymous users to login', () => {
    renderAt({ status: 'anonymous', user: null })
    expect(screen.getByText('Login page')).toBeInTheDocument()
  })

  it('denies users without a required role', () => {
    renderAt(user(['member']), ['admin'])
    expect(screen.getByRole('heading', { name: 'Access denied' })).toBeInTheDocument()
    expect(screen.queryByText('Admin area')).not.toBeInTheDocument()
  })

  it('renders the page for users with a required role', () => {
    renderAt(user(['admin']), ['admin'])
    expect(screen.getByText('Admin area')).toBeInTheDocument()
  })
})
