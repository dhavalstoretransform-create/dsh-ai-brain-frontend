// @vitest-environment node
/**
 * Guards vercel.json: API requests go to the backend (never to index.html), app routes fall back to
 * index.html for deep links, and missing build assets stay 404 instead of becoming HTML.
 * Vercel serves existing static files before rewrites and applies rewrites in order.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

interface Rewrite {
  source: string
  destination: string
}

const config = JSON.parse(readFileSync(resolve(__dirname, '../../vercel.json'), 'utf8')) as { rewrites: Rewrite[] }
const [proxy, fallback] = config.rewrites
const BACKEND = 'https://dsh-ai-brain-backend.vercel.app'

/** The fallback source is one regex group; anchor it as Vercel does. */
const fallbackMatches = (path: string) => new RegExp(`^${fallback!.source}$`).test(path)

describe('vercel.json routing', () => {
  it('has exactly the API proxy first, then the app fallback', () => {
    expect(config.rewrites).toHaveLength(2)
    expect(proxy).toEqual({ source: '/api/:path*', destination: `${BACKEND}/api/:path*` })
    expect(fallback!.destination).toBe('/index.html')
  })

  it('keeps the path unchanged through the proxy, so /api/v1/auth cookies match', () => {
    expect(proxy!.source.replace(':path*', 'v1/auth/refresh')).toBe('/api/v1/auth/refresh')
    expect(proxy!.destination.replace(':path*', 'v1/auth/refresh')).toBe(`${BACKEND}/api/v1/auth/refresh`)
  })

  it.each(['/', '/login', '/profile', '/usage', '/admin', '/admin/users', '/admin/users/new', '/admin/users/3f2a', '/admin/roles/member', '/admin/usage/users/1', '/conversations/abc', '/apiary', '/api-docs'])(
    'serves the app for %s',
    (path) => expect(fallbackMatches(path)).toBe(true),
  )

  it.each(['/api', '/api/', '/api/v1/health', '/api/v1/auth/refresh', '/assets/index-abc.js'])(
    'never serves index.html for %s',
    (path) => expect(fallbackMatches(path)).toBe(false),
  )
})
