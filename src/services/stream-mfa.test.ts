import { afterEach, expect, it, vi } from 'vitest'
import { onSessionEvent } from './auth-session'
import { getAccessToken, setAccessToken } from './auth-token'
import { streamRequest } from './stream-client'

afterEach(() => {
  vi.unstubAllGlobals()
  setAccessToken(null)
})

it('a stream refused with mfa_required ends the session and is not retried', async () => {
  setAccessToken('t')
  const fetchMock = vi.fn(async () => Response.json({ error: { code: 'mfa_required', message: 'x' } }, { status: 403 }))
  vi.stubGlobal('fetch', fetchMock)
  const events = vi.fn()
  const unsubscribe = onSessionEvent(events)

  await expect(streamRequest({ path: '/chat' }).next()).rejects.toMatchObject({ status: 403, code: 'mfa_required' })

  expect(events.mock.calls).toEqual([[{ type: 'mfa_required' }]])
  expect(getAccessToken()).toBeNull()
  expect(fetchMock).toHaveBeenCalledTimes(1)
  unsubscribe()
})
