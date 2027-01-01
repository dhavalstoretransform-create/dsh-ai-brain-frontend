import { expect, test } from '@playwright/test'
import { API_V1, APP_URL, E2E_PASSWORD, USERS, createAccount, signIn } from './fixtures'

const isLogin = (url: string) => url === `${API_V1}/auth/login`

test.describe('login', () => {
  test('valid credentials sign in and return to the page the user asked for', async ({ page }) => {
    const admin = await createAccount('admin')
    await page.goto('/profile')
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()

    await page.getByLabel('Email').fill(admin.email)
    await page.getByLabel('Password').fill(E2E_PASSWORD)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await page.getByLabel('Authenticator code').fill(await admin.authenticator!.code())
    await page.getByRole('button', { name: 'Verify and sign in' }).click()

    await expect(page).toHaveURL(/\/profile$/)
    await expect(page.getByRole('heading', { name: 'Admin Tester' })).toBeVisible()
  })

  test('email is matched case-insensitively', async ({ page }) => {
    await signIn(page, USERS.member.toUpperCase())
    await expect(page.getByRole('navigation', { name: 'Account' })).toBeVisible()
  })

  test('wrong password, unknown email and disabled account look identical', async ({ page }) => {
    const messages: string[] = []
    for (const [email, password] of [
      [USERS.member, 'not-the-right-password'],
      ['nobody@example.com', E2E_PASSWORD],
      [USERS.disabled, E2E_PASSWORD],
    ] as const) {
      const response = page.waitForResponse((r) => isLogin(r.url()))
      await signIn(page, email, password)
      expect((await response).status()).toBe(401)
      messages.push(await page.getByRole('alert').innerText())
      await expect(page.getByLabel('Password')).toHaveValue('')
    }

    expect(new Set(messages)).toEqual(new Set(['Invalid email or password.']))
  })

  test('missing or malformed credentials are caught before any request is sent', async ({ page }) => {
    const loginRequests: string[] = []
    page.on('request', (r) => {
      if (isLogin(r.url())) loginRequests.push(r.method())
    })
    await page.goto('/login')

    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByText('Enter your email address.')).toBeVisible()
    await expect(page.getByText('Enter your password.')).toBeVisible()

    await page.getByLabel('Email').fill('not-an-email')
    await page.getByLabel('Password').fill('x')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByText('Enter a valid email address.')).toBeVisible()

    expect(loginRequests).toEqual([])
  })

  test('an address the browser accepts but the backend rejects gets a safe 422 message', async ({ page }) => {
    const response = page.waitForResponse((r) => isLogin(r.url()))
    await signIn(page, 'someone@localhost.invalid-tld-', E2E_PASSWORD)
    expect((await response).status()).toBe(422)
    await expect(page.getByRole('alert')).toHaveText('Check your email address and password.')
  })

  test('repeated failures are rate limited, even with the right password', async ({ page }) => {
    // The E2E backend allows 3 failures per email (E2E_LOGIN_MAX_FAILURES_PER_EMAIL).
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const response = page.waitForResponse((r) => isLogin(r.url()))
      await signIn(page, USERS.ratelimit, 'wrong-password-123')
      expect((await response).status()).toBe(401)
    }

    const blocked = page.waitForResponse((r) => isLogin(r.url()))
    await signIn(page, USERS.ratelimit, E2E_PASSWORD)
    const response = await blocked
    expect(response.status()).toBe(429)
    expect(Number(response.headers()['retry-after'])).toBeGreaterThan(0)
    await expect(page.getByRole('alert')).toHaveText(/Too many sign-in attempts/)
  })

  test('an unreachable backend gives a clear message and no stack trace', async ({ page }) => {
    await page.route(`${API_V1}/auth/login`, (route) => route.abort('connectionrefused'))

    await signIn(page, USERS.member)

    await expect(page.getByRole('alert')).toHaveText(/Cannot reach the server/)
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled()
  })

  test('a backend crash is shown without its internal details', async ({ page }) => {
    await page.route(`${API_V1}/auth/login`, (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        headers: { 'Access-Control-Allow-Origin': APP_URL, 'Access-Control-Allow-Credentials': 'true' },
        body: JSON.stringify({ error: { code: 'internal_error', message: 'asyncpg.exceptions at 10.1.2.3' } }),
      }),
    )

    await signIn(page, USERS.member)

    await expect(page.getByRole('alert')).toHaveText('The service is temporarily unavailable. Please try again shortly.')
    await expect(page.getByText(/asyncpg|10\.1\.2\.3/)).toHaveCount(0)
  })
})
