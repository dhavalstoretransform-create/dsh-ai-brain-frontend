import { expect, test } from '@playwright/test'
import {
  API_V1,
  AUTH_COOKIE_URL,
  BROWSER_HEADERS,
  REFRESH_COOKIE,
  USERS,
  firstName,
  refreshCookieValue,
  signIn,
  signInAndCaptureToken,
} from './fixtures'

const isRefresh = (url: string) => url === `${API_V1}/auth/refresh`

test.describe('authentication journey', () => {
  test('login, reload, profile, token expiry, refresh, logout, access denied', async ({ page, request }) => {
    // 1-2. Sign in and land on the dashboard.
    const firstToken = await signInAndCaptureToken(page, USERS.member)
    const account = page.getByRole('navigation', { name: 'Account' })
    await expect(account.getByRole('link', { name: firstName('member') })).toBeVisible()

    // 3-4. Reload: the in-memory access token is gone; the HttpOnly cookie restores the session.
    const restore = page.waitForResponse((r) => isRefresh(r.url()))
    await page.reload()
    expect((await restore).status()).toBe(200)
    await expect(account.getByRole('link', { name: firstName('member') })).toBeVisible()

    // 5-6. Profile loads from GET /auth/me with the restored token.
    const me = page.waitForResponse((r) => r.url() === `${API_V1}/auth/me`)
    await account.getByRole('link', { name: firstName('member') }).click()
    expect((await me).status()).toBe(200)
    await expect(page.getByRole('heading', { name: 'Member Tester' })).toBeVisible()
    await expect(page.getByText(USERS.member)).toBeVisible()
    await expect(page.getByText('knowledge.read')).toBeVisible()

    // 7. The access token stops being accepted. The trigger is simulated (the next /auth/me
    //    carries an unusable token); the backend's 401, the refresh and the retry are all real.
    let expiredOnce = false
    await page.route(`${API_V1}/auth/me`, async (route) => {
      if (expiredOnce) return route.continue()
      expiredOnce = true
      await route.continue({ headers: { ...route.request().headers(), authorization: 'Bearer expired.access.token' } })
    })
    const cookieBefore = await refreshCookieValue(page)
    const responses: { url: string; status: number }[] = []
    page.on('response', (r) => {
      // The profile page also reads /auth/mfa; whether that lands before or after the refresh varies.
      if (r.url().startsWith(`${API_V1}/auth/`) && r.url() !== `${API_V1}/auth/mfa`) responses.push({ url: r.url().replace(API_V1, ''), status: r.status() })
    })

    // 8-9. Navigating to the profile again: 401 -> one refresh (rotation) -> retry succeeds.
    await page.getByRole('link', { name: 'DSH AI Brain' }).click()
    await account.getByRole('link', { name: firstName('member') }).click()
    await expect(page.getByRole('heading', { name: 'Member Tester' })).toBeVisible()
    await expect.poll(() => responses).toEqual([
      { url: '/auth/me', status: 401 },
      { url: '/auth/refresh', status: 200 },
      { url: '/auth/me', status: 200 },
    ])
    const cookieAfter = await refreshCookieValue(page)
    expect(cookieAfter).toBeTruthy()
    expect(cookieAfter).not.toBe(cookieBefore) // refresh token was rotated
    await page.unroute(`${API_V1}/auth/me`)

    // 10. Sign out.
    const logout = page.waitForResponse((r) => r.url() === `${API_V1}/auth/logout`)
    await page.getByRole('button', { name: 'Sign out' }).first().click()
    expect((await logout).status()).toBe(204)
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    expect(await refreshCookieValue(page)).toBeUndefined()

    // 11. Access is denied: in the app, and on the server for every token of that session.
    await page.goto('/profile')
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    const meAfterLogout = await request.get(`${API_V1}/auth/me`, {
      headers: { Authorization: `Bearer ${firstToken}` },
    })
    expect(meAfterLogout.status()).toBe(401)
    const refreshAfterLogout = await request.post(`${API_V1}/auth/refresh`, {
      headers: { ...BROWSER_HEADERS, Cookie: `${REFRESH_COOKIE}=${cookieAfter}` },
    })
    expect(refreshAfterLogout.status()).toBe(401)
  })

  test('the refresh cookie is HttpOnly, Secure, SameSite=Strict, scoped to /api/v1/auth', async ({ page }) => {
    await signInAndCaptureToken(page, USERS.member)

    const cookie = (await page.context().cookies(AUTH_COOKIE_URL)).find((c) => c.name === REFRESH_COOKIE)
    expect(cookie).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: 'Strict',
      path: '/api/v1/auth',
      domain: 'localhost',
    })
    expect(cookie!.expires).toBeGreaterThan(Date.now() / 1000 + 6 * 86400) // persistent, ~7 days

    // Not readable by page scripts, and no token anywhere in web storage.
    const exposed = await page.evaluate(() => ({
      cookie: document.cookie,
      storage: JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }),
    }))
    expect(exposed.cookie).not.toContain(REFRESH_COOKIE)
    expect(exposed.storage).not.toMatch(/eyJ|access_token|refresh/i)
  })

  test('the refresh cookie is never sent to non-auth API paths', async ({ page }) => {
    const sentCookies: string[] = []
    page.on('request', (r) => {
      if (r.url().startsWith(API_V1) && !r.url().startsWith(`${API_V1}/auth/`)) {
        sentCookies.push(r.headers()['cookie'] ?? '')
      }
    })
    await signInAndCaptureToken(page, USERS.member)
    await expect(page.getByText('Connected', { exact: true })).toBeVisible() // dashboard health check ran

    expect(sentCookies.length).toBeGreaterThan(0)
    expect(sentCookies.join('')).not.toContain(REFRESH_COOKIE)
  })
})

test.describe('session restoration', () => {
  test('two tabs restoring at the same moment share one session without tripping reuse detection', async ({
    context,
  }) => {
    const tabA = await context.newPage()
    await signIn(tabA, USERS.member)
    await expect(tabA.getByRole('heading', { name: 'DSH AI Brain' })).toBeVisible()
    const tabB = await context.newPage()

    const refreshes: number[] = []
    context.on('response', (r) => {
      if (isRefresh(r.url())) refreshes.push(r.status())
    })
    // Hold each refresh in flight for a moment so the two tabs' refreshes really overlap.
    // The browser has already attached the cookie, so without the cross-tab lock both would
    // present the same refresh token and reuse detection would end the session.
    await context.route(`${API_V1}/auth/refresh`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 300))
      await route.continue()
    })

    // Both tabs start with no access token. The Web Locks API makes the second tab wait,
    // so its refresh is sent after the first one finished, with the rotated cookie.
    await Promise.all([tabA.reload(), tabB.goto('/profile')])

    await expect(tabB.getByRole('heading', { name: 'Member Tester' })).toBeVisible()
    await expect(tabA.getByRole('navigation', { name: 'Account' })).toBeVisible()
    await expect.poll(() => refreshes.length).toBe(2)
    expect(refreshes).toEqual([200, 200])

    // The session survived: another reload still works.
    await tabA.reload()
    await expect(tabA.getByRole('navigation', { name: 'Account' })).toBeVisible()
  })

  test('signing out in one tab ends the session in the other at its next request', async ({ context }) => {
    const tabA = await context.newPage()
    await signIn(tabA, USERS.member)
    await expect(tabA.getByRole('heading', { name: 'DSH AI Brain' })).toBeVisible()
    const tabB = await context.newPage()
    await tabB.goto('/')
    await expect(tabB.getByRole('navigation', { name: 'Account' })).toBeVisible()

    await tabA.getByRole('button', { name: 'Sign out' }).click()
    await expect(tabA.getByRole('heading', { name: 'Sign in' })).toBeVisible()

    // Tab B still shows the app (known limitation: no cross-tab broadcast), but its next API
    // call is rejected by the server, the refresh fails, and it is sent to sign in.
    await tabB.getByRole('navigation', { name: 'Account' }).getByRole('link', { name: firstName('member') }).click()
    await expect(tabB.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    await expect(tabB.getByRole('status')).toHaveText('Your session has expired. Please sign in again.')
  })

  test('the session survives a browser restart (persistent refresh cookie)', async ({ browser }) => {
    const first = await browser.newContext()
    const page = await first.newPage()
    await signInAndCaptureToken(page, USERS.coach)
    const saved = await first.storageState()
    await first.close()

    const restarted = await browser.newContext({ storageState: saved })
    const again = await restarted.newPage()
    await again.goto('/profile')
    await expect(again.getByRole('heading', { name: 'Coach Tester' })).toBeVisible()
    await restarted.close()
  })

  test('refresh failure (cookie gone or tampered) leads to the login page', async ({ page }) => {
    await signInAndCaptureToken(page, USERS.member)

    await page.context().clearCookies()
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()

    await signInAndCaptureToken(page, USERS.member)
    const cookie = (await page.context().cookies(AUTH_COOKIE_URL)).find((c) => c.name === REFRESH_COOKIE)!
    await page.context().addCookies([{ ...cookie, value: `${cookie.value.slice(0, -4)}AAAA` }])
    const refresh = page.waitForResponse((r) => isRefresh(r.url()))
    await page.reload()
    expect((await refresh).status()).toBe(401)
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  })

  test('a network outage does not sign the user out', async ({ page, context }) => {
    await signInAndCaptureToken(page, USERS.member)

    await context.setOffline(true)
    await page.getByRole('navigation', { name: 'Account' }).getByRole('link', { name: firstName('member') }).click()
    // The profile and the multi-factor card load separately: each explains itself and can be retried.
    await expect(page.getByRole('alert')).toHaveText([/Cannot reach the server/, /Cannot reach the server/])

    await context.setOffline(false)
    await page.getByRole('button', { name: 'Try again' }).first().click()
    await expect(page.getByRole('heading', { name: 'Member Tester' })).toBeVisible()
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByRole('region', { name: 'Multi-factor authentication' }).getByText('Off')).toBeVisible()
  })

  test('replaying a rotated refresh token ends the session everywhere', async ({ page, playwright }) => {
    await signInAndCaptureToken(page, USERS.member)
    const stolen = await refreshCookieValue(page)
    const rotated = page.waitForResponse((r) => isRefresh(r.url()))
    await page.reload() // legitimate rotation
    expect((await rotated).status()).toBe(200)

    const attacker = await playwright.request.newContext()
    const replay = await attacker.post(`${API_V1}/auth/refresh`, {
      headers: { ...BROWSER_HEADERS, Cookie: `${REFRESH_COOKIE}=${stolen}` },
    })
    expect(replay.status()).toBe(401)
    await attacker.dispose()

    // The legitimate browser's session was revoked too (reuse detection).
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  })
})
