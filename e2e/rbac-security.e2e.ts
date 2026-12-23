import { expect, test } from '@playwright/test'
import {
  API_V1,
  BROWSER_HEADERS,
  E2E_PASSWORD,
  ROLE_PERMISSIONS,
  ROLES,
  USERS,
  apiLogin,
  firstName,
  signInAndCaptureToken,
} from './fixtures'

// endpoint -> roles allowed. All others must get 403; anonymous callers 401.
const READ_ENDPOINTS: Record<string, string[]> = {
  '/auth/me': ROLES,
  '/users': ['super_admin', 'owner', 'admin'],
  '/roles': ['super_admin', 'owner', 'admin'],
  '/knowledge/sources': ['super_admin', 'owner', 'admin'],
}

test.describe('RBAC with the real backend', () => {
  for (const role of ROLES) {
    test(`${role}: profile shows the backend's roles and permissions`, async ({ page }) => {
      await signInAndCaptureToken(page, USERS[role])
      await page.getByRole('navigation', { name: 'Account' }).getByRole('link', { name: firstName(role) }).click()

      await expect(page.getByRole('heading', { name: `${firstName(role)} Tester` })).toBeVisible()
      await expect(page.getByText(firstName(role), { exact: true }).last()).toBeVisible()
      const shown = await page.locator('dd span.font-mono').allInnerTexts()
      expect(shown).toEqual(ROLE_PERMISSIONS[role])
    })

    test(`${role}: the server allows exactly what the role grants`, async ({ request }) => {
      const { token } = await apiLogin(request, USERS[role])

      for (const [path, allowed] of Object.entries(READ_ENDPOINTS)) {
        const response = await request.get(`${API_V1}${path}`, { headers: { Authorization: `Bearer ${token}` } })
        const expected = allowed.includes(role) ? 200 : 403
        expect(response.status(), `${role} GET ${path}`).toBe(expected)
        if (expected === 403) {
          expect((await response.json()).error.code).toBe('permission_denied')
        }
      }
    })
  }

  test('anonymous calls to protected endpoints get 401', async ({ request }) => {
    for (const path of Object.keys(READ_ENDPOINTS)) {
      const response = await request.get(`${API_V1}${path}`)
      expect(response.status(), path).toBe(401)
      expect(response.headers()['www-authenticate']).toBe('Bearer')
    }
  })

  test('a member cannot escalate: role change, permission change and user edits are refused', async ({
    request,
  }) => {
    const member = await apiLogin(request, USERS.member)
    const admin = await apiLogin(request, USERS.admin)
    const auth = (token: string) => ({ Authorization: `Bearer ${token}` })
    const me = (await (await request.get(`${API_V1}/auth/me`, { headers: auth(member.token) })).json()) as {
      id: string
    }
    const adminMe = (await (await request.get(`${API_V1}/auth/me`, { headers: auth(admin.token) })).json()) as {
      id: string
    }

    const attempts = [
      request.patch(`${API_V1}/users/${me.id}`, { headers: auth(member.token), data: { roles: ['super_admin'] } }),
      request.put(`${API_V1}/roles/member/permissions`, {
        headers: auth(member.token),
        data: { permissions: ['knowledge.read', 'users.read'] },
      }),
      request.patch(`${API_V1}/users/${adminMe.id}`, { headers: auth(member.token), data: { first_name: 'Owned' } }),
      request.get(`${API_V1}/users/${adminMe.id}`, { headers: auth(member.token) }),
      // Admin may manage users but not grant themselves super_admin or change role permissions.
      request.put(`${API_V1}/roles/admin/permissions`, {
        headers: auth(admin.token),
        data: { permissions: ['system.manage'] },
      }),
    ]
    for (const response of await Promise.all(attempts)) {
      expect(response.status(), response.url()).toBe(403)
    }

    const after = (await (await request.get(`${API_V1}/auth/me`, { headers: auth(member.token) })).json()) as {
      roles: string[]
    }
    expect(after.roles).toEqual(['member'])
  })
})

test.describe('security', () => {
  test('tampered and forged access tokens are rejected', async ({ request }) => {
    const { token } = await apiLogin(request, USERS.member)
    const [header, payload] = token.split('.')
    const claims = JSON.parse(Buffer.from(payload!, 'base64url').toString()) as Record<string, unknown>
    const forgedPayload = Buffer.from(JSON.stringify({ ...claims, sub: '00000000-0000-0000-0000-000000000001' })).toString(
      'base64url',
    )
    const noneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')

    for (const bad of [
      `${token.slice(0, -4)}AAAA`, // signature altered
      `${header}.${forgedPayload}.${token.split('.')[2]}`, // user id swapped, old signature
      `${noneHeader}.${payload}.`, // alg=none
      'not-a-token',
    ]) {
      const response = await request.get(`${API_V1}/auth/me`, { headers: { Authorization: `Bearer ${bad}` } })
      expect(response.status()).toBe(401)
    }
  })

  test('a page on another origin cannot sign in or read API responses (CORS)', async ({ page }) => {
    // A stand-in for an attacker's site: same browser, different origin.
    await page.route('http://evil.localhost:9999/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>evil</title>' }),
    )
    await page.goto('http://evil.localhost:9999/')

    const result = await page.evaluate(
      async ({ api, email, password }) => {
        const attempt = async (input: string, init?: RequestInit) => {
          try {
            const response = await fetch(input, init)
            return `status ${response.status}`
          } catch {
            return 'blocked'
          }
        }
        return {
          login: await attempt(`${api}/auth/login`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json', 'X-CSRF-Protection': '1' },
            body: JSON.stringify({ email, password }),
          }),
          refresh: await attempt(`${api}/auth/refresh`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'X-CSRF-Protection': '1' },
          }),
          health: await attempt(`${api}/health`),
        }
      },
      { api: API_V1, email: USERS.member, password: E2E_PASSWORD },
    )

    expect(result).toEqual({ login: 'blocked', refresh: 'blocked', health: 'blocked' })
  })

  test('a cross-site form post cannot use the refresh cookie (CSRF)', async ({ page, request }) => {
    await signInAndCaptureToken(page, USERS.member)

    // A form can send cookies cross-site but cannot add the X-CSRF-Protection header.
    const forged = await request.post(`${API_V1}/auth/refresh`, {
      headers: { Origin: 'http://evil.localhost:9999', 'Content-Type': 'application/x-www-form-urlencoded' },
      data: '',
    })
    expect(forged.status()).toBe(403)
    expect((await forged.json()).error.code).toBe('csrf_rejected')

    const wrongOrigin = await request.post(`${API_V1}/auth/logout`, {
      headers: { ...BROWSER_HEADERS, Origin: 'http://127.0.0.1:5174' },
    })
    expect(wrongOrigin.status()).toBe(403)

    // The real session is untouched.
    await page.reload()
    await expect(page.getByRole('navigation', { name: 'Account' })).toBeVisible()
  })

  test('concurrent refreshes with one cookie never leave two live sessions', async ({ playwright }) => {
    const client = await playwright.request.newContext()
    const { cookie } = await apiLogin(client, USERS.owner)
    await client.dispose()

    const racers = await Promise.all(
      Array.from({ length: 3 }, async () => {
        const ctx = await playwright.request.newContext()
        const response = await ctx.post(`${API_V1}/auth/refresh`, {
          headers: { ...BROWSER_HEADERS, Cookie: `dsh_refresh=${cookie}` },
        })
        const status = response.status()
        const next = /dsh_refresh=([^;]*)/.exec(response.headers()['set-cookie'] ?? '')?.[1]
        await ctx.dispose()
        return { status, next }
      }),
    )

    const statuses = racers.map((r) => r.status)
    expect(statuses.every((s) => s === 200 || s === 401)).toBe(true)
    expect(statuses.filter((s) => s === 200).length).toBeLessThanOrEqual(1)

    // Whatever won, reuse detection has revoked the whole session: no cookie still works.
    for (const { next } of racers) {
      if (!next) continue
      const ctx = await playwright.request.newContext()
      const retry = await ctx.post(`${API_V1}/auth/refresh`, {
        headers: { ...BROWSER_HEADERS, Cookie: `dsh_refresh=${next}` },
      })
      expect(retry.status()).toBe(401)
      await ctx.dispose()
    }
  })

  test('errors never echo submitted secrets and carry a request id', async ({ request }) => {
    const response = await request.post(`${API_V1}/auth/login`, {
      headers: BROWSER_HEADERS,
      data: { email: 'bad', password: 'my-secret-password-42', extra: true },
    })
    expect(response.status()).toBe(422)
    const text = await response.text()
    expect(text).not.toContain('my-secret-password-42')
    expect(JSON.parse(text).error.request_id).toBe(response.headers()['x-request-id'])
  })
})
