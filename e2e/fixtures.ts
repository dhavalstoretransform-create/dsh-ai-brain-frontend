import { type APIRequestContext, expect, type Page } from '@playwright/test'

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

/** Seeded permissions per role (backend app/modules/users/permissions.py, INITIAL_ROLES). */
export const ROLE_PERMISSIONS: Record<Role, string[]> = {
  super_admin: [
    'agents.manage',
    'knowledge.approve',
    'knowledge.manage',
    'knowledge.read',
    'roles.manage',
    'roles.read',
    'system.manage',
    'users.create',
    'users.deactivate',
    'users.read',
    'users.update',
  ],
  owner: [
    'agents.manage',
    'knowledge.approve',
    'knowledge.manage',
    'knowledge.read',
    'roles.manage',
    'roles.read',
    'users.create',
    'users.deactivate',
    'users.read',
    'users.update',
  ],
  admin: [
    'agents.manage',
    'knowledge.manage',
    'knowledge.read',
    'roles.read',
    'users.create',
    'users.deactivate',
    'users.read',
    'users.update',
  ],
  member: ['knowledge.read'],
  coach: ['knowledge.read'],
}

/** First name the seed gives each role ("super_admin" -> "Super Admin"). */
export function firstName(role: Role | 'ratelimit'): string {
  return role.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

/** Headers a browser on the app origin sends to the cookie endpoints. */
export const BROWSER_HEADERS = { Origin: APP_URL, 'X-CSRF-Protection': '1' }

export async function signIn(page: Page, email: string, password = E2E_PASSWORD): Promise<void> {
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

/** Sign in through the UI and return the access token the backend issued. */
export async function signInAndCaptureToken(page: Page, email: string): Promise<string> {
  const login = page.waitForResponse((r) => r.url() === `${API_V1}/auth/login` && r.request().method() === 'POST')
  await signIn(page, email)
  const response = await login
  expect(response.status()).toBe(200)
  const body = (await response.json()) as { access_token: string }
  await expect(page.getByRole('heading', { name: 'DSH AI Brain' })).toBeVisible()
  return body.access_token
}

/** Log in directly against the API (as the browser would), for server-side checks. */
export async function apiLogin(request: APIRequestContext, email: string): Promise<{ token: string; cookie: string }> {
  const response = await request.post(`${API_V1}/auth/login`, {
    headers: BROWSER_HEADERS,
    data: { email, password: E2E_PASSWORD },
  })
  expect(response.status(), await response.text()).toBe(200)
  const cookie = /dsh_refresh=([^;]+)/.exec(response.headers()['set-cookie'] ?? '')?.[1]
  expect(cookie).toBeTruthy()
  return { token: ((await response.json()) as { access_token: string }).access_token, cookie: cookie! }
}

export async function refreshCookieValue(page: Page): Promise<string | undefined> {
  return (await page.context().cookies(AUTH_COOKIE_URL)).find((c) => c.name === REFRESH_COOKIE)?.value
}
