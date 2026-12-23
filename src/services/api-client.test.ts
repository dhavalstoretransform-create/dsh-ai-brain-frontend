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

describe('token lifecycle', () => {
  it('uses the token from login on API calls, and none after logout', async () => {
    setAccessToken(null)
    mockAuth((config) => respond(config, config.url === '/auth/login' ? 200 : 204, tokenResponse('login-token')))
    const api = mockApi((config) => respond(config, 200, {}))

    await loginRequest('ada@example.com', 'secret-password')
    await apiClient.get('/a')
    await logoutRequest()
    await apiClient.get('/health')

    expect(api.mock.calls[0]![0].headers.get('Authorization')).toBe('Bearer login-token')
    expect(api.mock.calls[1]![0].headers.get('Authorization')).toBeFalsy()
  })

  it('a protected request after logout is rejected and does not resurrect the session', async () => {
    setAccessToken(null)
    mockAuth((config) => respond(config, 401, { error: { code: 'not_authenticated', message: 'expired' } }))
    mockApi((config) => respond(config, 401))
    const events = vi.fn()
    const unsubscribe = onSessionEvent(events)

    await expect(apiClient.get('/auth/me')).rejects.toMatchObject({ status: 401 })

    expect(getAccessToken()).toBeNull()
    expect(events).toHaveBeenCalledWith({ type: 'expired' })
    unsubscribe()
  })

  it('never writes tokens or credentials to browser storage or the console', async () => {
    const log = vi.spyOn(console, 'log')
    const warn = vi.spyOn(console, 'warn')
    const error = vi.spyOn(console, 'error')
    mockAuth((config) => respond(config, 200, tokenResponse('secret-access-token')))
    mockApi(apiAccepting('secret-access-token'))

    await loginRequest('ada@example.com', 'secret-password')
    await refreshSession()
    await apiClient.get('/a')

    const stored = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + document.cookie
    expect(stored).not.toMatch(/secret-access-token|secret-password/)
    for (const spy of [log, warn, error]) {
      expect(JSON.stringify(spy.mock.calls)).not.toMatch(/secret-access-token|secret-password/)
    }
  })

  it('does not end the session when refresh is refused for a non-session reason (e.g. CSRF)', async () => {
    mockAuth((config) => respond(config, 403, { error: { code: 'csrf_rejected', message: 'blocked' } }))
    const events = vi.fn()
    const unsubscribe = onSessionEvent(events)

    await expect(refreshSession()).rejects.toMatchObject({ status: 403, code: 'csrf_rejected' })

    expect(getAccessToken()).toBe('old-token')
    expect(events).not.toHaveBeenCalled()
    unsubscribe()
  })

  it('allows a new refresh after the previous one finished', async () => {
    const refresh = mockAuth((config) => respond(config, 200, tokenResponse(`token-${Date.now()}`)))

    await refreshSession()
    await refreshSession()

    expect(refresh).toHaveBeenCalledTimes(2)
  })
})

describe('cross-tab refresh', () => {
  it('runs the refresh inside the shared Web Lock, so tabs never refresh at the same time', async () => {
    const order: string[] = []
    const request = vi.fn(async (_name: string, task: () => Promise<unknown>) => {
      order.push('lock-acquired')
      const result = await task()
      order.push('lock-released')
      return result
    })
    vi.stubGlobal('navigator', { ...navigator, locks: { request } })
    mockAuth((config) => {
      order.push('refresh-request')
      return respond(config, 200, tokenResponse('new-token'))
    })

    try {
      await refreshSession()
    } finally {
      vi.unstubAllGlobals()
    }

    expect(request).toHaveBeenCalledWith('dsh-ai-brain:auth-refresh', expect.any(Function))
    expect(order).toEqual(['lock-acquired', 'refresh-request', 'lock-released'])
  })

  it('still refreshes in browsers without the Web Locks API', async () => {
    vi.stubGlobal('navigator', { ...navigator, locks: undefined })
    const refresh = mockAuth((config) => respond(config, 200, tokenResponse('new-token')))

    try {
      await refreshSession()
    } finally {
      vi.unstubAllGlobals()
    }

    expect(refresh).toHaveBeenCalledTimes(1)
  })
})
