import { expect, type Page, request as apiRequest } from '@playwright/test'
import { Authenticator } from './totp.ts'

export const API_PORT = 8011
export const APP_PORT = 5174
// Both on "localhost": with a SameSite=Strict cookie, 127.0.0.1 would be a different site.
export const API_URL = `http://localhost:${API_PORT}`
export const APP_URL = `http://localhost:${APP_PORT}`
export const API_V1 = `${API_URL}/api/v1`
export const REFRESH_COOKIE = 'dsh_refresh'
// The cookie is scoped to Path=/api/v1/auth: cookie lookups must use a URL under that path.
export const AUTH_COOKIE_URL = `${API_V1}/auth/refresh`

/**
 * Password of the seeded accounts. Test-only: the accounts exist only in the throwaway local
 * "*_e2e_test" database, which is recreated on every run.
 */
export const E2E_PASSWORD = 'e2e-local-only-passphrase-2026'

/** Seeded by the backend's scripts/e2e_server.py (keep in sync). */
export const USERS = {
  super_admin: 'e2e.super_admin@example.com',
  owner: 'e2e.owner@example.com',
  admin: 'e2e.admin@example.com',
  member: 'e2e.member@example.com',
  coach: 'e2e.coach@example.com',
  disabled: 'e2e.disabled@example.com',
  ratelimit: 'e2e.ratelimit@example.com',
} as const

export type Role = 'super_admin' | 'owner' | 'admin' | 'member' | 'coach'
export const ROLES: Role[] = ['super_admin', 'owner', 'admin', 'member', 'coach']

/** Roles whose holders must use MFA (backend MFA_REQUIRED_ROLES). */
export const MFA_ROLES: Role[] = ['super_admin', 'owner', 'admin']

/** Seeded permissions per role (backend app/modules/users/permissions.py, INITIAL_ROLES). */
export const ROLE_PERMISSIONS: Record<Role, string[]> = {
  super_admin: [
    'agents.manage',
    'conversations.use',
    'knowledge.approve',
    'knowledge.manage',
    'knowledge.read',
    'roles.manage',
    'roles.read',
    'system.manage',
    'usage.read',
    'users.create',
    'users.deactivate',
    'users.mfa_reset',
    'users.read',
    'users.update',
  ],
  owner: [
    'agents.manage',
    'conversations.use',
    'knowledge.approve',
    'knowledge.manage',
    'knowledge.read',
    'roles.manage',
    'roles.read',
    'usage.read',
    'users.create',
    'users.deactivate',
    'users.mfa_reset',
    'users.read',
    'users.update',
  ],
  admin: [
    'agents.manage',
    'conversations.use',
    'knowledge.manage',
    'knowledge.read',
    'roles.read',
    'users.create',
    'users.deactivate',
    'users.read',
    'users.update',
  ],
  member: ['conversations.use', 'knowledge.read'],
  coach: ['knowledge.read'],
}

/** First name the seed gives each role ("super_admin" -> "Super Admin"). */
export function firstName(role: Role | 'ratelimit'): string {
  return role.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

/** Headers a browser on the app origin sends to the cookie endpoints. */
export const BROWSER_HEADERS = { Origin: APP_URL, 'X-CSRF-Protection': '1' }

/** An account as the tests use it; `authenticator` is set once the account has MFA. */
export interface Account {
  id: string
  email: string
  authenticator?: Authenticator
  recoveryCodes: string[]
}

/** Name of the environment variable through which global-setup.ts passes the super admin's token. */
export const E2E_ADMIN_TOKEN = 'E2E_ADMIN_TOKEN'

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` })
export const adminHeaders = () => bearer(process.env[E2E_ADMIN_TOKEN]!)

interface Session {
  token: string
  cookie: string
}

/** POST to an auth endpoint as the browser would, from a throwaway client that keeps no cookies. */
async function authPost(path: string, data: unknown): Promise<{ body: Record<string, unknown>; cookie?: string }> {
  const client = await apiRequest.newContext()
  try {
    const response = await client.post(`${API_V1}${path}`, { headers: BROWSER_HEADERS, data })
    expect(response.status(), path).toBe(200)
    const cookie = /dsh_refresh=([^;]+)/.exec(response.headers()['set-cookie'] ?? '')?.[1]
    return { body: (await response.json()) as Record<string, unknown>, cookie }
  } finally {
    await client.dispose()
  }
}

function toSession({ body, cookie }: Awaited<ReturnType<typeof authPost>>): Session {
  expect(body.status).toBe('ok')
  expect(cookie).toBeTruthy()
  return { token: body.access_token as string, cookie: cookie! }
}

/** First sign-in of an account whose role needs MFA: set it up through the API. */
export async function enrollByApi(
  email: string,
): Promise<Session & { authenticator: Authenticator; recoveryCodes: string[] }> {
  const login = await authPost('/auth/login', { email, password: E2E_PASSWORD })
  expect(login.body.status).toBe('mfa_enrollment_required')
  expect(login.cookie).toBeUndefined() // no session before the second step
  const challenge = { challenge_token: login.body.challenge_token }
  const { body } = await authPost('/auth/mfa/challenge/enrollment', challenge)
  const authenticator = new Authenticator(body.secret as string)
  const confirmed = await authPost('/auth/mfa/challenge/enrollment/confirm', {
    ...challenge,
    code: await authenticator.code(),
  })
  return { ...toSession(confirmed), authenticator, recoveryCodes: confirmed.body.recovery_codes as string[] }
}

let created = 0

/**
 * A new account with the same name as the seeded one for its role. Tests that sign in as a role that needs
 * MFA use their own account, so no test depends on codes or secrets used by another.
 * `enroll: false` leaves the first set-up to the test.
 */
export async function createAccount(role: Role, { enroll = MFA_ROLES.includes(role) } = {}): Promise<Account> {
  created += 1
  const email = `e2e.${role}.${Date.now()}.${created}@example.com`
  const client = await apiRequest.newContext()
  try {
    const response = await client.post(`${API_V1}/users`, {
      headers: adminHeaders(),
      data: {
        email,
        password: E2E_PASSWORD,
        first_name: firstName(role),
        last_name: 'Tester',
        roles: [role],
        is_verified: true,
      },
    })
    expect(response.status(), await response.text()).toBe(201)
    const { id } = (await response.json()) as { id: string }
    if (!enroll) return { id, email, recoveryCodes: [] }
    const { authenticator, recoveryCodes } = await enrollByApi(email)
    return { id, email, authenticator, recoveryCodes }
  } finally {
    await client.dispose()
  }
}

/** The account a role's tests sign in with: its own where MFA is needed, otherwise the seeded one. */
export async function accountFor(role: Role): Promise<Account | string> {
  return MFA_ROLES.includes(role) ? createAccount(role) : USERS[role]
}

/** Fill in the password form. An account with MFA is then on the code step. */
export async function submitPassword(page: Page, email: string, password = E2E_PASSWORD): Promise<void> {
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

/** Sign in through the UI, including the authenticator code if the account has MFA. */
export async function signIn(page: Page, account: Account | string, password = E2E_PASSWORD): Promise<void> {
  if (typeof account === 'string') return submitPassword(page, account, password)
  await submitPassword(page, account.email, password)
  if (!account.authenticator) return
  await page.getByLabel('Authenticator code').fill(await account.authenticator.code())
  await page.getByRole('button', { name: 'Verify and sign in' }).click()
}

/** Sign in through the UI and return the access token the backend issued. */
export async function signInAndCaptureToken(page: Page, account: Account | string): Promise<string> {
  const lastStep = typeof account !== 'string' && account.authenticator ? '/auth/mfa/challenge' : '/auth/login'
  const login = page.waitForResponse((r) => r.url() === `${API_V1}${lastStep}` && r.request().method() === 'POST')
  await signIn(page, account)
  const response = await login
  expect(response.status()).toBe(200)
  const body = (await response.json()) as { access_token: string }
  await expect(page.getByRole('heading', { name: 'DSH AI Brain' })).toBeVisible()
  return body.access_token
}

/** Log in directly against the API (as the browser would), for server-side checks. */
export async function apiLogin(account: Account | string): Promise<Session> {
  const email = typeof account === 'string' ? account : account.email
  const login = await authPost('/auth/login', { email, password: E2E_PASSWORD })
  if (typeof account === 'string' || !account.authenticator) return toSession(login)
  expect(login.body.status).toBe('mfa_required')
  expect(login.cookie).toBeUndefined()
  const code = await account.authenticator.code()
  return toSession(await authPost('/auth/mfa/challenge', { challenge_token: login.body.challenge_token, code }))
}

export async function refreshCookieValue(page: Page): Promise<string | undefined> {
  return (await page.context().cookies(AUTH_COOKIE_URL)).find((c) => c.name === REFRESH_COOKIE)?.value
}
