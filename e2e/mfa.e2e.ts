import { type APIRequestContext, expect, type Page, test } from '@playwright/test'
import {
  type Account,
  adminHeaders,
  API_V1,
  BROWSER_HEADERS,
  bearer,
  createAccount,
  E2E_PASSWORD,
  refreshCookieValue,
  signIn,
  signInAndCaptureToken,
  submitPassword,
  USERS,
} from './fixtures'
import { Authenticator } from './totp'

const account = (page: Page) => page.getByRole('navigation', { name: 'Account' })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const mfaCard = (page: Page) => page.getByRole('region', { name: 'Multi-factor authentication' })
const signInHeading = (page: Page) => page.getByRole('heading', { name: 'Sign in' })

/** Enter the password and return the challenge token the backend issued. */
async function reachChallenge(page: Page, email: string): Promise<string> {
  const login = page.waitForResponse((r) => r.url() === `${API_V1}/auth/login` && r.request().method() === 'POST')
  await submitPassword(page, email)
  const body = (await (await login).json()) as { challenge_token: string; access_token?: string }
  expect(body.access_token).toBeUndefined()
  return body.challenge_token
}

/** Submit the code or recovery code step and return the backend's status. */
async function answer(page: Page, label: string, value: string): Promise<number> {
  const response = page.waitForResponse(
    (r) => r.url() === `${API_V1}/auth/mfa/challenge` && r.request().method() === 'POST',
  )
  await expect(button(page, 'Verify and sign in')).toBeEnabled()
  await page.getByLabel(label).fill(value)
  await button(page, 'Verify and sign in').click()
  return (await response).status()
}

/** Read the key shown for typing by hand, as a user would put it in an app. */
async function readManualKey(page: Page): Promise<Authenticator> {
  await expect(page.getByRole('img', { name: 'QR code for your authenticator app' })).toBeVisible()
  return new Authenticator((await page.getByTestId('manual-key').innerText()).replace(/\s/g, ''))
}

/** Note the recovery codes, confirm having saved them, and go on. */
async function saveRecoveryCodes(page: Page, next: string): Promise<string[]> {
  const codes = page.getByRole('list', { name: 'Recovery codes' }).getByRole('listitem')
  await expect(codes).toHaveCount(10)
  const saved = await codes.allInnerTexts()
  await expect(button(page, next)).toBeDisabled()
  await page.getByLabel('I have saved these recovery codes').check()
  await button(page, next).click()
  return saved
}

/** The challenge token gives no access of any kind, whatever the page does. */
async function expectNoAccess(request: APIRequestContext, challenge: string): Promise<void> {
  for (const path of ['/auth/me', '/auth/mfa', '/users']) {
    expect((await request.get(`${API_V1}${path}`, { headers: bearer(challenge) })).status(), path).toBe(401)
  }
}

test.describe('first sign-in of an account that must use MFA', () => {
  test('set-up: key, wrong code, right code, recovery codes, and only then the app', async ({ page, request }) => {
    const admin = await createAccount('admin', { enroll: false })
    const challenge = await reachChallenge(page, admin.email)
    await expect(page.getByRole('heading', { name: 'Set up multi-factor authentication' })).toBeVisible()
    await expectNoAccess(request, challenge)
    expect(await refreshCookieValue(page)).toBeUndefined()

    await button(page, 'Start set-up').click()
    const authenticator = await readManualKey(page)
    await page.getByLabel('Authenticator code').fill(authenticator.wrongCode())
    await button(page, 'Confirm').click()
    await expect(page.getByText(/That code was not accepted/)).toBeVisible()
    expect(await refreshCookieValue(page)).toBeUndefined()

    await page.getByLabel('Authenticator code').fill(await authenticator.code())
    await button(page, 'Confirm').click()
    await expect(page.getByRole('heading', { name: 'Save your recovery codes' })).toBeVisible()
    await expect(account(page)).toHaveCount(0) // the app is not open yet
    const codes = await saveRecoveryCodes(page, 'Continue to DSH AI Brain')
    expect(new Set(codes).size).toBe(10)

    await expect(account(page)).toBeVisible()
    await page.goto('/admin/users') // a reload: the refreshed session still counts as verified
    await expect(page.getByRole('heading', { name: 'Users' })).toBeVisible()
    await expect(page.getByText(codes[0]!)).toHaveCount(0)
  })
})

test.describe('sign-in with MFA', () => {
  test('a code is needed every time, and each code works once', async ({ page, request }) => {
    const admin = await createAccount('admin')
    const challenge = await reachChallenge(page, admin.email)
    await expect(page.getByLabel('Authenticator code')).toBeFocused()
    await expectNoAccess(request, challenge)
    expect(await refreshCookieValue(page)).toBeUndefined()

    const code = await admin.authenticator!.code()
    expect(await answer(page, 'Authenticator code', code)).toBe(200)
    await expect(account(page)).toBeVisible()
    await button(page, 'Sign out').click()
    await expect(signInHeading(page)).toBeVisible()

    await reachChallenge(page, admin.email)
    expect(await answer(page, 'Authenticator code', code)).toBe(422)
    await expect(page.getByText(/That code was not accepted/)).toBeVisible()
    await expect(account(page)).toHaveCount(0)
    expect(await answer(page, 'Authenticator code', await admin.authenticator!.code())).toBe(200)
    await expect(account(page)).toBeVisible()
  })

  test('opening a protected address during the code step leads back to sign-in', async ({ page }) => {
    const owner = await createAccount('owner')
    for (const path of ['/admin/users', '/profile', '/']) {
      await reachChallenge(page, owner.email)
      await expect(page.getByLabel('Authenticator code')).toBeVisible()
      await page.goto(path)
      await expect(signInHeading(page)).toBeVisible()
      await expect(page).toHaveURL(/\/login$/)
    }
  })

  test('a recovery code works once', async ({ page }) => {
    const admin = await createAccount('admin')
    const [first] = admin.recoveryCodes
    await reachChallenge(page, admin.email)
    await button(page, 'Use a recovery code').click()
    expect(await answer(page, 'Recovery code', first!.toUpperCase().replace('-', ' '))).toBe(200)
    await expect(account(page)).toBeVisible()
    await page.goto('/profile')
    await expect(mfaCard(page).getByText('Unused recovery codes: 9.')).toBeVisible()
    await account(page).getByRole('button', { name: 'Sign out' }).click()

    await expect(signInHeading(page)).toBeVisible()
    await reachChallenge(page, admin.email)
    await button(page, 'Use a recovery code').click()
    expect(await answer(page, 'Recovery code', first!)).toBe(422)
    await expect(page.getByText(/That recovery code was not accepted/)).toBeVisible()
    await button(page, 'Use an authenticator code').click()
    expect(await answer(page, 'Authenticator code', await admin.authenticator!.code())).toBe(200)
  })

  test('five wrong codes end the step, and ten lock the second factor for a while', async ({ page, request }) => {
    const admin = await createAccount('admin')
    const wrong = admin.authenticator!.wrongCode()
    for (let round = 0; round < 2; round += 1) {
      const challenge = await reachChallenge(page, admin.email)
      for (let attempt = 1; attempt <= 4; attempt += 1) expect(await answer(page, 'Authenticator code', wrong)).toBe(422)
      expect(await answer(page, 'Authenticator code', wrong)).toBe(401)
      await expect(signInHeading(page)).toBeVisible()
      await expect(page.getByRole('alert')).toHaveText(/expired or was tried too many times/)

      const late = await request.post(`${API_V1}/auth/mfa/challenge`, {
        headers: BROWSER_HEADERS,
        data: { challenge_token: challenge, recovery_code: admin.recoveryCodes[0] },
      })
      expect(late.status()).toBe(401) // a used-up challenge stays dead, even with a good answer
    }

    await reachChallenge(page, admin.email)
    expect(await answer(page, 'Authenticator code', await admin.authenticator!.code())).toBe(429)
    await expect(page.getByRole('alert')).toHaveText(/Too many attempts\. Please wait 1[45] minutes/)
    await expect(account(page)).toHaveCount(0)
  })
})

test.describe('managing your own MFA', () => {
  test('a member turns it on, gets new codes, changes the app and turns it off', async ({ page }) => {
    const member = await createAccount('member')
    const password = async () => page.getByLabel('Your password').fill(E2E_PASSWORD)
    const currentCode = async (app: Authenticator) =>
      page.getByLabel('Current authenticator code').fill(await app.code())
    await signIn(page, member)
    await account(page).getByRole('link', { name: 'Member' }).click()
    await expect(mfaCard(page).getByText('Off', { exact: true })).toBeVisible()

    await button(page, 'Set up').click()
    await page.getByLabel('Your password').fill('not-the-right-password')
    await button(page, 'Continue').click()
    await expect(page.getByText('That password is not correct.')).toBeVisible()
    await password()
    await button(page, 'Continue').click()
    const first = await readManualKey(page)
    await page.getByLabel('Authenticator code').fill(await first.code())
    await button(page, 'Confirm').click()
    const original = await saveRecoveryCodes(page, 'Done')
    await expect(mfaCard(page).getByText('On', { exact: true })).toBeVisible()

    await button(page, 'Get new recovery codes').click()
    await currentCode(first)
    await button(page, 'Get new codes').click()
    const renewed = await saveRecoveryCodes(page, 'Done')
    expect(renewed.some((code) => original.includes(code))).toBe(false)

    await button(page, 'Use a different app').click()
    await password()
    await currentCode(first)
    await button(page, 'Continue').click()
    const second = await readManualKey(page)
    await page.getByLabel('Authenticator code').fill(await second.code())
    await button(page, 'Confirm').click()
    await saveRecoveryCodes(page, 'Done')

    await button(page, 'Turn off').click()
    await password()
    await currentCode(second)
    await button(page, 'Turn off').click()
    await expect(page.getByText('Multi-factor authentication is off.')).toBeVisible()

    await account(page).getByRole('button', { name: 'Sign out' }).click()
    await expect(signInHeading(page)).toBeVisible()
    await submitPassword(page, member.email)
    await expect(account(page)).toBeVisible()
  })

  test('a role that requires it cannot turn it off', async ({ page, request }) => {
    const admin = await createAccount('admin')
    const token = await signInAndCaptureToken(page, admin)
    await page.goto('/profile')
    await expect(mfaCard(page).getByText(/Your role requires it/)).toBeVisible()
    await expect(button(page, 'Turn off')).toHaveCount(0)

    const refused = await request.post(`${API_V1}/auth/mfa/disable`, {
      headers: bearer(token),
      data: { password: E2E_PASSWORD, code: await admin.authenticator!.code() },
    })
    expect(refused.status()).toBe(403)
  })
})

test.describe('administration', () => {
  test("an owner resets a user's MFA, which signs them out", async ({ page, browser }) => {
    const owner = await createAccount('owner')
    const target: Account = await createAccount('admin')
    const other = await browser.newContext()
    const targetPage = await other.newPage()
    await signInAndCaptureToken(targetPage, target)

    await signInAndCaptureToken(page, owner)
    await page.goto(`/admin/users/${target.id}`)
    await button(page, 'Reset MFA').click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Reset MFA' }).click()
    await expect(page.getByText('Multi-factor authentication was reset.')).toBeVisible()
    await expect(button(page, 'Reset MFA')).toHaveCount(0)

    await targetPage.reload()
    await expect(signInHeading(targetPage)).toBeVisible()
    await submitPassword(targetPage, target.email)
    await expect(targetPage.getByRole('heading', { name: 'Set up multi-factor authentication' })).toBeVisible()
    await other.close()
  })

  test('an admin without the permission is not offered a reset, and the server refuses it', async ({
    page,
    request,
  }) => {
    const admin = await createAccount('admin')
    const other = await createAccount('admin')
    const token = await signInAndCaptureToken(page, admin)
    await page.goto(`/admin/users/${other.id}`)
    await expect(page.getByRole('heading', { name: 'Admin Tester' })).toBeVisible()
    await expect(button(page, 'Reset MFA')).toHaveCount(0)
    const refused = await request.post(`${API_V1}/users/${other.id}/mfa/reset`, { headers: bearer(token) })
    expect(refused.status()).toBe(403)
  })

  test('a member promoted to a role that needs MFA must sign in again and set it up', async ({ page, request }) => {
    const member = await createAccount('member')
    const token = await signInAndCaptureToken(page, member)
    const promoted = await request.patch(`${API_V1}/users/${member.id}`, {
      headers: adminHeaders(),
      data: { roles: ['admin'] },
    })
    expect(promoted.status()).toBe(200)
    // The open session gains nothing from the new role.
    expect((await request.get(`${API_V1}/users`, { headers: bearer(token) })).ok()).toBe(false)

    await page.getByRole('link', { name: 'My usage' }).first().click()
    await expect(signInHeading(page)).toBeVisible()
    await submitPassword(page, member.email)
    await expect(page.getByRole('heading', { name: 'Set up multi-factor authentication' })).toBeVisible()
  })
})

test('a member without MFA signs in with the password alone', async ({ page }) => {
  await signInAndCaptureToken(page, USERS.member)
  await expect(account(page)).toBeVisible()
})
