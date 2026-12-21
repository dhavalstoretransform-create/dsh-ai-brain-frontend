import type { InternalAxiosRequestConfig } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { respond, tokenResponse } from '@/test/auth-fixtures'
import { apiClient } from './api-client'
import { ApiError } from './api-error'
import { authClient, CSRF_HEADER, loginRequest, logoutRequest, onSessionEvent, refreshSession } from './auth-session'
import { getAccessToken, setAccessToken } from './auth-token'

type Handler = (config: InternalAxiosRequestConfig) => ReturnType<typeof respond>

const originalApiAdapter = apiClient.defaults.adapter
const originalAuthAdapter = authClient.defaults.adapter

function mockApi(handler: Handler) {
  const adapter = vi.fn(handler)
  apiClient.defaults.adapter = adapter
  return adapter
}

function mockAuth(handler: Handler) {
  const adapter = vi.fn(handler)
  authClient.defaults.adapter = adapter
  return adapter
}

/** API that accepts only the given access token. */
function apiAccepting(token: string): Handler {
  return (config) =>
    config.headers.get('Authorization') === `Bearer ${token}` ? respond(config, 200, { ok: true }) : respond(config, 401)
}

beforeEach(() => setAccessToken('old-token'))
afterEach(() => {
  apiClient.defaults.adapter = originalApiAdapter
  authClient.defaults.adapter = originalAuthAdapter
  setAccessToken(null)
})

describe('session refresh', () => {
  it('shares one refresh request between concurrent callers', async () => {
    const refresh = mockAuth((config) => respond(config, 200, tokenResponse('new-token')))
    const events = vi.fn()
    const unsubscribe = onSessionEvent(events)

    const [a, b] = await Promise.all([refreshSession(), refreshSession()])

    expect(refresh).toHaveBeenCalledTimes(1)
    expect(a.access_token).toBe('new-token')
    expect(b).toBe(a)
    expect(getAccessToken()).toBe('new-token')
    expect(events).toHaveBeenCalledWith(expect.objectContaining({ type: 'refreshed' }))
    unsubscribe()
  })

  it('reports an expired session and forgets the access token when refresh is rejected', async () => {
    mockAuth((config) => respond(config, 401))
    const events = vi.fn()
    const unsubscribe = onSessionEvent(events)

    await expect(refreshSession()).rejects.toBeInstanceOf(ApiError)

    expect(getAccessToken()).toBeNull()
    expect(events).toHaveBeenCalledWith({ type: 'expired' })
    unsubscribe()
  })

  it('does not end the session on a network error', async () => {
    mockAuth(() => Promise.reject(new Error('offline')))
    const events = vi.fn()
    const unsubscribe = onSessionEvent(events)

    await expect(refreshSession()).rejects.toBeInstanceOf(ApiError)

    expect(getAccessToken()).toBe('old-token')
    expect(events).not.toHaveBeenCalled()
    unsubscribe()
  })

  it('sends cookies and the CSRF header to auth endpoints only', async () => {
    const auth = mockAuth((config) => respond(config, 200, tokenResponse('t')))
    const api = mockApi((config) => respond(config, 200, {}))

    await loginRequest('ada@example.com', 'secret-password')
    await apiClient.get('/health')

    const authConfig = auth.mock.calls[0]![0]
    expect(authConfig.withCredentials).toBe(true)
    expect(authConfig.headers.get(CSRF_HEADER)).toBe('1')
    expect(api.mock.calls[0]![0].withCredentials).toBeFalsy()
  })

  it('logout clears the access token even when the server is unreachable', async () => {
    mockAuth(() => Promise.reject(new Error('offline')))

    await logoutRequest()

    expect(getAccessToken()).toBeNull()
  })
})

describe('apiClient 401 handling', () => {
  it('refreshes once and retries the failed request with the new token', async () => {
    const api = mockApi(apiAccepting('new-token'))
    const refresh = mockAuth((config) => respond(config, 200, tokenResponse('new-token')))

    const { data } = await apiClient.get('/users')

    expect(data).toEqual({ ok: true })
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(api).toHaveBeenCalledTimes(2)
  })

  it('uses a single refresh for many requests that fail at the same time', async () => {
    const api = mockApi(apiAccepting('new-token'))
    const refresh = mockAuth((config) => respond(config, 200, tokenResponse('new-token')))

    const results = await Promise.all([apiClient.get('/a'), apiClient.get('/b'), apiClient.post('/c', {})])

    expect(results.map((r) => r.status)).toEqual([200, 200, 200])
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(api).toHaveBeenCalledTimes(6)
  })

  it('gives up without looping when the session cannot be refreshed', async () => {
    const api = mockApi((config) => respond(config, 401))
    const refresh = mockAuth((config) => respond(config, 401))

    await expect(apiClient.get('/users')).rejects.toMatchObject({ status: 401 })

    expect(refresh).toHaveBeenCalledTimes(1)
    expect(api).toHaveBeenCalledTimes(1)
  })

  it('retries at most once even if the retried request is rejected again', async () => {
    const api = mockApi((config) => respond(config, 401))
    const refresh = mockAuth((config) => respond(config, 200, tokenResponse('new-token')))

    await expect(apiClient.get('/users')).rejects.toMatchObject({ status: 401 })

    expect(refresh).toHaveBeenCalledTimes(1)
    expect(api).toHaveBeenCalledTimes(2)
  })

  it('does not refresh for other errors', async () => {
    mockApi((config) => respond(config, 403, { error: { code: 'permission_denied', message: 'No.' } }))
    const refresh = mockAuth((config) => respond(config, 200, tokenResponse('x')))

    await expect(apiClient.get('/users')).rejects.toMatchObject({ status: 403, code: 'permission_denied' })

    expect(refresh).not.toHaveBeenCalled()
  })
})
