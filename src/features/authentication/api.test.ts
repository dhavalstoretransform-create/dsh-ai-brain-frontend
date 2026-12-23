import type { InternalAxiosRequestConfig } from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@/services/api-client'
import { authClient } from '@/services/auth-session'
import { setAccessToken } from '@/services/auth-token'
import { respond, tokenResponse } from '@/test/auth-fixtures'
import { fetchCurrentUser } from './api'

const originalApi = apiClient.defaults.adapter
const originalAuth = authClient.defaults.adapter

afterEach(() => {
  apiClient.defaults.adapter = originalApi
  authClient.defaults.adapter = originalAuth
  setAccessToken(null)
})

describe('fetchCurrentUser', () => {
  it('reads GET /auth/me and maps it to the UI user', async () => {
    setAccessToken('t')
    const api = vi.fn((config: InternalAxiosRequestConfig) => respond(config, 200, tokenResponse('t').user))
    apiClient.defaults.adapter = api

    const user = await fetchCurrentUser()

    expect(api.mock.calls[0]![0].url).toBe('/auth/me')
    expect(api.mock.calls[0]![0].method).toBe('get')
    expect(user).toEqual({
      id: 'user-1',
      email: 'ada@example.com',
      firstName: 'Ada',
      lastName: 'Lovelace',
      isVerified: true,
      lastLoginAt: null,
      roles: ['member'],
      permissions: ['knowledge.read'],
    })
  })

  it('refreshes an expired access token and retries', async () => {
    setAccessToken('expired')
    apiClient.defaults.adapter = vi.fn((config: InternalAxiosRequestConfig) =>
      config.headers.get('Authorization') === 'Bearer fresh'
        ? respond(config, 200, tokenResponse('fresh').user)
        : respond(config, 401),
    )
    const refresh = vi.fn((config: InternalAxiosRequestConfig) => respond(config, 200, tokenResponse('fresh')))
    authClient.defaults.adapter = refresh

    const user = await fetchCurrentUser()

    expect(user.email).toBe('ada@example.com')
    expect(refresh).toHaveBeenCalledTimes(1)
  })
})
