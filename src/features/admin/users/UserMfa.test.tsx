import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { InternalAxiosRequestConfig } from 'axios'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { ToastProvider } from '@/components/ui/ToastProvider'
import { AuthProvider } from '@/features/authentication/AuthProvider'
import { apiClient } from '@/services/api-client'
import { authenticated, respond } from '@/test/auth-fixtures'
import { UserDetailPage } from './pages/UserDetailPage'

const user = userEvent.setup({ delay: null })
const original = apiClient.defaults.adapter
afterEach(() => {
  apiClient.defaults.adapter = original
})

const PERMS = ['users.read', 'users.mfa_reset', 'knowledge.read']

function setup({ permissions = PERMS, enabled = true as boolean | undefined, actorId = 'user-1', resetStatus = 204 } = {}) {
  const posts: string[] = []
  let current = enabled
  apiClient.defaults.adapter = (config: InternalAxiosRequestConfig) => {
    if (config.method === 'post') {
      posts.push(config.url!)
      if (resetStatus === 204) current = false
      return respond(config, resetStatus, resetStatus === 204 ? '' : { error: { code: 'permission_denied', message: 'BACKEND' } })
    }
    return respond(config, 200, {
      id: 'u-2',
      email: 'grace@example.com',
      first_name: 'Grace',
      last_name: 'Hopper',
      is_active: true,
      is_verified: true,
      roles: ['member'],
      last_login_at: null,
      created_at: '2026-12-01T10:00:00Z',
      updated_at: '2026-12-02T10:00:00Z',
      ...(current === undefined ? {} : { mfa_enabled: current }),
    })
  }
  render(
    <AuthProvider initialState={authenticated({ id: actorId, permissions })}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/admin/users/u-2']}>
          <Routes>
            <Route path="/admin/users/:userId" element={<UserDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </AuthProvider>,
  )
  return posts
}

const resetButton = () => screen.queryByRole('button', { name: 'Reset MFA' })

describe('administrative MFA reset', () => {
  it('resets after confirmation and shows the new state', async () => {
    const posts = setup()
    await user.click(await screen.findByRole('button', { name: 'Reset MFA' }))
    expect(posts).toEqual([])
    expect(screen.getByRole('alertdialog')).toHaveTextContent('signed out everywhere')
    await user.click(screen.getAllByRole('button', { name: 'Reset MFA' }).at(-1)!)
    await waitFor(() => expect(resetButton()).not.toBeInTheDocument())
    expect(posts).toEqual(['/users/u-2/mfa/reset'])
  })

  it.each([
    ['the permission is missing', { permissions: ['users.read'] }],
    ['the user has no factor', { enabled: false }],
    ['it is your own account', { actorId: 'u-2' }],
  ])('is not offered when %s', async (_case, options) => {
    setup(options)
    await screen.findByRole('heading', { name: 'Grace Hopper' })
    expect(resetButton()).not.toBeInTheDocument()
  })

  it('shows a refusal in the dialog', async () => {
    setup({ resetStatus: 403 })
    await user.click(await screen.findByRole('button', { name: 'Reset MFA' }))
    await user.click(screen.getAllByRole('button', { name: 'Reset MFA' }).at(-1)!)
    expect(await screen.findByRole('alert')).toHaveTextContent("You don't have permission")
    expect(screen.queryByText('BACKEND')).not.toBeInTheDocument()
  })
})
