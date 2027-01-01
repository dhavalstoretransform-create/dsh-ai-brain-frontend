/**
 * The whole sign-in path with multi-factor authentication: real provider, route guard, login page and
 * HTTP clients, with only the network replaced (axios adapters).
 */
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { InternalAxiosRequestConfig } from 'axios'
import { StrictMode } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@/services/api-client'
import { authClient, CSRF_HEADER, refreshSession } from '@/services/auth-session'
import { getAccessToken, setAccessToken } from '@/services/auth-token'
import { respond, tokenResponse } from '@/test/auth-fixtures'
import { AuthProvider } from '../AuthProvider'
import { useAuth } from '../auth-context'
import { ProtectedRoute } from '../components/ProtectedRoute'
import { LoginPage } from '../pages/LoginPage'

const user = userEvent.setup({ delay: null })
const CHALLENGE = 'challenge-token-0123456789'
const SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'
const URI = `otpauth://totp/DSH%20AI%20Brain:ada%40example.com?secret=${SECRET}&issuer=DSH%20AI%20Brain`
const CODES = ['k7m2p-x9qrt', 'abcde-23456']
const BACKEND_TEXT = 'BACKEND INTERNAL TEXT'

type Reply = (config: InternalAxiosRequestConfig) => ReturnType<typeof respond>
const error =
  (status: number, code: string, details: unknown[] = [], headers = {}): Reply =>
  (config) =>
    respond(config, status, { error: { code, message: BACKEND_TEXT, details } }, headers)
const wrong = (field: string) => error(422, 'validation_error', [{ field, message: BACKEND_TEXT }])
const ok =
  (data: unknown): Reply =>
  (config) =>
    respond(config, 200, data)
const challenge = (status: 'mfa_required' | 'mfa_enrollment_required') =>
  ok({ status, challenge_token: CHALLENGE, expires_in: 300 })
const session = (token = 'session-token') => ({ status: 'ok', ...tokenResponse(token) })

const originalAuth = authClient.defaults.adapter
const originalApi = apiClient.defaults.adapter
let routes: Record<string, Reply[]>
let authCalls: InternalAxiosRequestConfig[]
let apiCalls: InternalAxiosRequestConfig[]

beforeEach(() => {
  routes = { '/auth/refresh': [error(401, 'not_authenticated')] }
  authCalls = []
  apiCalls = []
  setAccessToken(null)
  authClient.defaults.adapter = (config) => {
    authCalls.push(config)
    const replies = routes[config.url!]
    if (!replies?.length) throw new Error(`Unexpected request to ${config.url}`)
    return (replies.length > 1 ? replies.shift()! : replies[0]!)(config)
  }
  apiClient.defaults.adapter = (config) => {
    apiCalls.push(config)
    return respond(config, 200, {})
  }
})
afterEach(() => {
  authClient.defaults.adapter = originalAuth
  apiClient.defaults.adapter = originalApi
  setAccessToken(null)
})

function Account() {
  const { state, signOut } = useAuth()
  return (
    <>
      <h1>Admin page</h1>
      <p>{state.status}</p>
      <button type="button" onClick={() => void signOut()}>
        Sign out
      </button>
    </>
  )
}

function renderApp(path = '/admin') {
  const router = createMemoryRouter(
    [
      { path: '/login', element: <LoginPage /> },
      {
        element: <ProtectedRoute />,
        children: [
          { path: '/', element: <h1>Home</h1> },
          { path: '/admin', element: <Account /> },
        ],
      },
    ],
    { initialEntries: [path] },
  )
  render(
    <StrictMode>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </StrictMode>,
  )
  return router
}

const sent = (url: string) => authCalls.filter((c) => c.url === url).map((c) => JSON.parse(c.data as string) as unknown)
const button = (name: string) => screen.getByRole('button', { name })

async function submitPassword() {
  await user.type(await screen.findByLabelText('Email'), 'ada@example.com')
  await user.type(screen.getByLabelText('Password'), 'correct-password')
  await user.click(button('Sign in'))
}

async function reachCodeStep(...replies: Reply[]) {
  routes['/auth/login'] = [challenge('mfa_required')]
  routes['/auth/mfa/challenge'] = replies
  const router = renderApp()
  await submitPassword()
  await screen.findByRole('heading', { name: 'Enter your authenticator code' })
  return router
}

async function enterCode(code = '123456', label = 'Authenticator code', submit = 'Verify and sign in') {
  await user.type(screen.getByLabelText(label), code)
  await user.click(button(submit))
}

async function reachQrStep(...confirmations: Reply[]) {
  routes['/auth/login'] = [challenge('mfa_enrollment_required')]
  routes['/auth/mfa/challenge/enrollment'] = [ok({ secret: SECRET, otpauth_uri: URI, expires_in: 600 })]
  routes['/auth/mfa/challenge/enrollment/confirm'] = confirmations
  const router = renderApp()
  await submitPassword()
  await user.click(await screen.findByRole('button', { name: 'Start set-up' }))
  await screen.findByRole('heading', { name: 'Set up your authenticator app' })
  return router
}

describe('password step', () => {
  it('signs a member in without any extra step', async () => {
    routes['/auth/login'] = [ok(session())]
    renderApp()
    await submitPassword()
    expect(await screen.findByRole('heading', { name: 'Admin page' })).toBeInTheDocument()
    expect(getAccessToken()).toBe('session-token')
    expect(authCalls.some((c) => c.url?.includes('mfa'))).toBe(false)
  })

  it('still accepts a backend without multi-factor authentication (no status field)', async () => {
    routes['/auth/login'] = [ok(tokenResponse('old-backend-token'))]
    renderApp()
    await submitPassword()
    expect(await screen.findByRole('heading', { name: 'Admin page' })).toBeInTheDocument()
  })

  it('keeps an invalid password on the password form', async () => {
    routes['/auth/login'] = [error(401, 'not_authenticated')]
    renderApp()
    await submitPassword()
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password.')
    expect(screen.queryByLabelText('Authenticator code')).not.toBeInTheDocument()
  })

  it('explains a server that cannot check the second step', async () => {
    routes['/auth/login'] = [error(503, 'mfa_unavailable')]
    renderApp()
    await submitPassword()
    expect(await screen.findByRole('alert')).toHaveTextContent('Multi-factor authentication is not available right now')
  })

  it.each([
    ['an unknown status', { ...session(), status: 'something_new' }],
    ['a challenge without a token', { status: 'mfa_required', expires_in: 300 }],
    ['a challenge status that also carries an access token', { ...session(), status: 'mfa_required' }],
    ['a session without a user', { status: 'ok', access_token: 'x' }],
    ['a session without a token', { ...session(), access_token: undefined }],
    [
      'a session that has not passed its multi-factor step',
      { ...session(), user: { ...session().user, mfa_required: true, mfa_enabled: true, mfa_verified: false } },
    ],
    ['an empty answer', null],
  ])('never signs in on %s', async (_case, body) => {
    routes['/auth/login'] = [ok(body)]
    renderApp()
    await submitPassword()
    expect(await screen.findByRole('alert')).toHaveTextContent('Sign-in failed. Please try again.')
    expect(getAccessToken()).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Admin page' })).not.toBeInTheDocument()
  })
})

describe('authenticator code step', () => {
  it('signs in only after the code is accepted, and returns to the page asked for', async () => {
    await reachCodeStep(ok(session()))
    expect(screen.getByLabelText('Authenticator code')).toHaveFocus()

    await enterCode('123 456')

    expect(await screen.findByRole('heading', { name: 'Admin page' })).toBeInTheDocument()
    expect(sent('/auth/mfa/challenge')).toEqual([{ challenge_token: CHALLENGE, code: '123456' }])
    expect(getAccessToken()).toBe('session-token')
  })

  it('checks the format before asking the backend', async () => {
    await reachCodeStep(ok(session()))
    await enterCode('12a')
    expect(screen.getByText('Enter the 6-digit code from your authenticator app.')).toBeInTheDocument()
    expect(screen.getByLabelText('Authenticator code')).toHaveAttribute('aria-invalid', 'true')
    expect(sent('/auth/mfa/challenge')).toEqual([])
  })

  it('lets the user try again after a wrong code', async () => {
    await reachCodeStep(wrong('code'), ok(session()))
    await enterCode('000000')
    expect(await screen.findByText(/That code was not accepted/)).toBeInTheDocument()
    expect(screen.queryByText(BACKEND_TEXT)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Authenticator code')).toHaveValue('')
    expect(screen.getByLabelText('Authenticator code')).toHaveFocus()
    expect(getAccessToken()).toBeNull()

    await enterCode('123456')
    expect(await screen.findByRole('heading', { name: 'Admin page' })).toBeInTheDocument()
  })

  it('goes back to the password when the challenge has ended', async () => {
    await reachCodeStep(error(401, 'not_authenticated'))
    await enterCode()
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('has expired or was tried too many times')
    expect(screen.getByLabelText('Password')).toHaveValue('')
    expect(sent('/auth/mfa/challenge')).toHaveLength(1) // no refresh-and-retry
  })

  it('says how long to wait when rate limited, and keeps the step open', async () => {
    await reachCodeStep(error(429, 'rate_limited', [], { 'retry-after': '840' }))
    await enterCode()
    expect(await screen.findByRole('alert')).toHaveTextContent('Please wait 14 minutes')
    expect(button('Verify and sign in')).toBeEnabled()
  })

  it('does not sign in on an unexpected answer', async () => {
    await reachCodeStep(ok({ status: 'mfa_required', challenge_token: 'another', expires_in: 1 }))
    await enterCode()
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong')
    expect(getAccessToken()).toBeNull()
  })

  it('sends one request while checking', async () => {
    await reachCodeStep(() => new Promise(() => {}))
    await enterCode()
    expect(button('Checking…')).toBeDisabled()
    await user.type(screen.getByLabelText('Authenticator code'), '{Enter}')
    expect(sent('/auth/mfa/challenge')).toHaveLength(1)
  })
})

describe('recovery code step', () => {
  async function reachRecoveryStep(...replies: Reply[]) {
    await reachCodeStep(...replies)
    await user.click(button('Use a recovery code'))
  }

  it('signs in with a recovery code, however it is typed', async () => {
    await reachRecoveryStep(ok(session()))
    expect(screen.getByLabelText('Recovery code')).toHaveFocus()
    expect(screen.getByText(/Each code works only once/)).toBeInTheDocument()
    await enterCode('K7M2P X9QRT', 'Recovery code')
    expect(await screen.findByRole('heading', { name: 'Admin page' })).toBeInTheDocument()
    expect(sent('/auth/mfa/challenge')).toEqual([{ challenge_token: CHALLENGE, recovery_code: 'k7m2p-x9qrt' }])
  })

  // The backend gives one answer for both, and so does the screen: it cannot tell them apart.
  it.each(['an invalid', 'a previously used'])('refuses %s code and stays on the step', async () => {
    await reachRecoveryStep(wrong('recovery_code'))
    await enterCode('k7m2p-x9qrt', 'Recovery code')
    expect(await screen.findByText(/That recovery code was not accepted/)).toBeInTheDocument()
    expect(getAccessToken()).toBeNull()
  })

  it('checks the format first', async () => {
    await reachRecoveryStep(ok(session()))
    await enterCode('k7m2p', 'Recovery code')
    expect(screen.getByText(/two groups of five/)).toBeInTheDocument()
    expect(sent('/auth/mfa/challenge')).toEqual([])
  })

  it('switches both ways without keeping what was typed, and back to the password', async () => {
    await reachRecoveryStep(ok(session()))
    await user.type(screen.getByLabelText('Recovery code'), 'k7m2p')
    await user.click(button('Use an authenticator code'))
    expect(screen.getByLabelText('Authenticator code')).toHaveValue('')
    await user.click(button('Use a recovery code'))
    expect(screen.getByLabelText('Recovery code')).toHaveValue('')
    await user.click(button('Back to sign in'))
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('set-up step', () => {
  it('draws the QR code locally and shows the key for typing by hand', async () => {
    await reachQrStep()
    const qr = screen.getByRole('img', { name: 'QR code for your authenticator app' })
    expect(qr.tagName.toLowerCase()).toBe('svg')
    expect(qr.querySelector('path')?.getAttribute('d')?.length).toBeGreaterThan(1000)
    expect(document.querySelector('img, image, iframe, [src], [href*="otpauth"]')).toBeNull()
    expect(screen.getByTestId('manual-key')).toHaveTextContent('JBSW Y3DP EHPK 3PXP')
    expect(sent('/auth/mfa/challenge/enrollment')).toEqual([{ challenge_token: CHALLENGE }]) // once, even in StrictMode
  })

  it('opens the app only after the code is confirmed and the recovery codes are saved', async () => {
    await reachQrStep(ok({ ...session(), recovery_codes: CODES }))
    await enterCode('123456', 'Authenticator code', 'Confirm')

    expect(await screen.findByRole('heading', { name: 'Save your recovery codes' })).toHaveFocus()
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(CODES)
    expect(screen.queryByTestId('manual-key')).not.toBeInTheDocument()
    const next = button('Continue to DSH AI Brain')
    expect(next).toBeDisabled()

    await user.click(screen.getByLabelText('I have saved these recovery codes'))
    await user.click(next)
    expect(await screen.findByRole('heading', { name: 'Admin page' })).toBeInTheDocument()
    expect(screen.queryByText(CODES[0]!)).not.toBeInTheDocument()
    expect(sent('/auth/mfa/challenge/enrollment/confirm')).toEqual([{ challenge_token: CHALLENGE, code: '123456' }])
  })

  it('keeps the same key after a wrong code', async () => {
    await reachQrStep(wrong('code'))
    await enterCode('000000', 'Authenticator code', 'Confirm')
    expect(await screen.findByText(/That code was not accepted/)).toBeInTheDocument()
    expect(screen.getByTestId('manual-key')).toBeInTheDocument()
    expect(sent('/auth/mfa/challenge/enrollment')).toHaveLength(1)
    expect(getAccessToken()).toBeNull()
  })

  it('goes back to the password when the challenge expired', async () => {
    await reachQrStep(error(401, 'not_authenticated'))
    await enterCode('123456', 'Authenticator code', 'Confirm')
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Please sign in again')
    expect(screen.queryByTestId('manual-key')).not.toBeInTheDocument()
  })

  it('goes back to the password when it expired before the key was requested', async () => {
    routes['/auth/login'] = [challenge('mfa_enrollment_required')]
    routes['/auth/mfa/challenge/enrollment'] = [error(401, 'not_authenticated')]
    renderApp()
    await submitPassword()
    await user.click(await screen.findByRole('button', { name: 'Start set-up' }))
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('explains rate limiting', async () => {
    await reachQrStep(error(429, 'rate_limited'))
    await enterCode('123456', 'Authenticator code', 'Confirm')
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts. Please wait a few minutes')
  })

  it('shows that it is working', async () => {
    await reachQrStep(() => new Promise(() => {}))
    await enterCode('123456', 'Authenticator code', 'Confirm')
    expect(button('Checking…')).toBeDisabled()
  })
})

describe('session security', () => {
  it('never uses the challenge token as an access token, and sends it only to the challenge endpoint', async () => {
    await reachCodeStep(wrong('code'))
    expect(getAccessToken()).toBeNull()
    await apiClient.get('/users') // any other request made meanwhile
    await enterCode()
    await screen.findByText(/That code was not accepted/)

    for (const config of [...authCalls, ...apiCalls]) {
      expect(config.headers.get('Authorization')).toBeFalsy()
      if (config.url !== '/auth/mfa/challenge') expect(JSON.stringify([config.url, config.data, config.params])).not.toContain(CHALLENGE)
    }
    expect(authCalls.at(-1)!.headers.get(CSRF_HEADER)).toBe('1')
  })

  it('forgets an earlier session token when the password leads to a challenge', async () => {
    routes['/auth/login'] = [challenge('mfa_required')]
    renderApp()
    await screen.findByLabelText('Email')
    setAccessToken('left-over')
    await submitPassword()
    await screen.findByLabelText('Authenticator code')
    expect(getAccessToken()).toBeNull()
  })

  it.each(['/admin', '/'])('sends direct navigation to %s back to sign-in while a step is open', async (path) => {
    const router = await reachCodeStep(ok(session()))
    await act(() => router.navigate(path))
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Admin page' })).not.toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')
  })

  it('keeps the app closed while the recovery codes are on screen', async () => {
    const router = await reachQrStep(ok({ ...session(), recovery_codes: CODES }))
    await enterCode('123456', 'Authenticator code', 'Confirm')
    await screen.findByRole('heading', { name: 'Save your recovery codes' })
    expect(router.state.location.pathname).toBe('/login')
    expect(screen.queryByRole('heading', { name: 'Admin page' })).not.toBeInTheDocument()
  })

  it('refreshes normally after a multi-factor sign-in', async () => {
    await reachCodeStep(ok(session()))
    await enterCode()
    await screen.findByRole('heading', { name: 'Admin page' })
    routes['/auth/refresh'] = [ok(session('rotated-token'))]
    await act(async () => void (await refreshSession()))
    expect(getAccessToken()).toBe('rotated-token')
    expect(screen.getByText('authenticated')).toBeInTheDocument()
  })

  it('signs out when the backend rejects the refresh', async () => {
    await reachCodeStep(ok(session()))
    await enterCode()
    await screen.findByRole('heading', { name: 'Admin page' })
    await act(async () => void (await refreshSession().catch(() => undefined)))
    expect(await screen.findByText('Your session has expired. Please sign in again.')).toBeInTheDocument()
    expect(getAccessToken()).toBeNull()
  })

  it('logs out, and asks for the code again at the next sign-in', async () => {
    await reachCodeStep(ok(session()))
    await enterCode()
    await screen.findByRole('heading', { name: 'Admin page' })
    routes['/auth/logout'] = [(config) => respond(config, 204)]
    await user.click(button('Sign out'))
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(getAccessToken()).toBeNull()
    await submitPassword()
    expect(await screen.findByLabelText('Authenticator code')).toHaveValue('')
  })

  it('ends the session once when the backend answers mfa_required, without refreshing', async () => {
    routes['/auth/login'] = [ok(session())]
    renderApp()
    await submitPassword()
    await screen.findByRole('heading', { name: 'Admin page' })
    const refreshes = authCalls.filter((c) => c.url === '/auth/refresh').length
    apiClient.defaults.adapter = error(403, 'mfa_required')

    await act(async () => {
      await Promise.allSettled([apiClient.get('/users'), apiClient.get('/roles')])
    })

    expect(await screen.findByText(/Your account needs multi-factor authentication/)).toBeInTheDocument()
    expect(getAccessToken()).toBeNull()
    expect(authCalls.filter((c) => c.url === '/auth/refresh')).toHaveLength(refreshes)
  })

  it('ignores a late mfa_required answer for a session that has been replaced', async () => {
    setAccessToken('old')
    apiClient.defaults.adapter = (config) => {
      setAccessToken('new')
      return error(403, 'mfa_required')(config)
    }
    await expect(apiClient.get('/users')).rejects.toMatchObject({ code: 'mfa_required' })
    expect(getAccessToken()).toBe('new')
  })

  it('keeps the session on an ordinary 403', async () => {
    setAccessToken('t')
    apiClient.defaults.adapter = error(403, 'permission_denied')
    await expect(apiClient.get('/users')).rejects.toMatchObject({ status: 403 })
    expect(getAccessToken()).toBe('t')
  })

  it('leaves no secret in storage, cookies, the address, history or the console', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) => vi.spyOn(console, name))
    const router = await reachQrStep(ok({ ...session(), recovery_codes: CODES }))
    await enterCode('654321', 'Authenticator code', 'Confirm')
    await user.click(await screen.findByLabelText('I have saved these recovery codes'))
    await user.click(button('Continue to DSH AI Brain'))
    await waitFor(() => expect(router.state.location.pathname).toBe('/admin'))

    const places = JSON.stringify([
      { ...localStorage },
      { ...sessionStorage },
      document.cookie,
      router.state.location,
      window.history.state,
      spies.map((spy) => spy.mock.calls),
    ])
    for (const secret of [CHALLENGE, SECRET, '654321', 'session-token', 'correct-password', ...CODES]) {
      expect(places).not.toContain(secret)
    }
  })
})
