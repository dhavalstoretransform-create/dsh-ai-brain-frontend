import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@/services/api-client'
import { createUser, listUsers, setUserRoles, setUserStatus, updateProfile } from './api'

const wire = {
  id: 'u-1',
  email: 'ada@example.com',
  first_name: 'Ada',
  last_name: 'Lovelace',
  is_active: true,
  is_verified: false,
  roles: ['member'],
  last_login_at: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-02T00:00:00Z',
}

afterEach(() => vi.restoreAllMocks())

describe('users api', () => {
  it('lists users with server-side search, status and paging', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: { items: [wire], total: 41, page: 3, page_size: 20 } } as never)
    const page = await listUsers({ page: 3, pageSize: 20, search: 'ada', isActive: false })
    expect(get).toHaveBeenCalledWith('/users', { params: { page: 3, page_size: 20, search: 'ada', is_active: false }, signal: undefined })
    expect(page).toMatchObject({ total: 41, page: 3, pageSize: 20 })
    expect(page.items[0]).toMatchObject({ id: 'u-1', firstName: 'Ada', isVerified: false, lastLoginAt: null })
  })

  it('omits empty filters', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: { items: [], total: 0, page: 1, page_size: 20 } } as never)
    await listUsers({ page: 1, pageSize: 20 })
    expect(get).toHaveBeenCalledWith('/users', { params: { page: 1, page_size: 20 }, signal: undefined })
  })

  it('creates a user with snake_case fields and omits roles when not chosen', async () => {
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: wire } as never)
    await createUser({ email: 'a@b.co', password: 'pw', firstName: 'A', lastName: 'B', isVerified: true })
    expect(post).toHaveBeenCalledWith('/users', { email: 'a@b.co', password: 'pw', first_name: 'A', last_name: 'B', is_verified: true })
  })

  it('never sends roles with profile changes, and roles on their own', async () => {
    const patch = vi.spyOn(apiClient, 'patch').mockResolvedValue({ data: wire } as never)
    await updateProfile('u-1', { firstName: 'Ada' })
    expect(patch).toHaveBeenLastCalledWith('/users/u-1', { first_name: 'Ada' })
    await setUserRoles('u-1', ['admin'])
    expect(patch).toHaveBeenLastCalledWith('/users/u-1', { roles: ['admin'] })
    await setUserStatus('u/../x', false)
    expect(patch).toHaveBeenLastCalledWith('/users/u%2F..%2Fx/status', { is_active: false })
  })
})
