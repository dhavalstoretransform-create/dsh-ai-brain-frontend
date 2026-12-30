/**
 * The only module that reads `import.meta.env`. Everything else imports `env`.
 * Values are validated once at startup so a misconfigured build fails loudly.
 */

/** The backend's API prefix; the frontend calls version 1. */
const API_V1_SUFFIX = '/api/v1'

/**
 * Where the browser sends API requests (the URL of `/api/v1`), from `VITE_API_BASE_URL`:
 *
 * - An absolute URL is the backend's origin, as before: `http://localhost:8000` gives
 *   `http://localhost:8000/api/v1`.
 * - `/api` means the backend is proxied under this site's own `/api` (production on Vercel,
 *   see vercel.json): requests go to `/api/v1` on the same origin. Only `/api` is accepted,
 *   because the backend scopes the refresh cookie to `/api/v1/auth`; any other prefix would
 *   stop the browser from sending it.
 */
export function resolveApiV1Url(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`Missing required environment variable ${name}. See .env.example.`)
  }
  if (value.replace(/\/+$/, '') === '/api') return API_V1_SUFFIX
  if (value.startsWith('/')) {
    throw new Error(`Environment variable ${name} must be an absolute URL or "/api", got "${value}".`)
  }
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error(`Environment variable ${name} must be an absolute URL or "/api", got "${value}".`)
  }
  // Only web origins: a value such as "C:/path" also parses as a URL (scheme "c:").
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`Environment variable ${name} must be an http(s) URL or "/api", got "${value}".`)
  }
  return `${url.toString().replace(/\/+$/, '')}${API_V1_SUFFIX}`
}

export const env = {
  apiV1Url: resolveApiV1Url('VITE_API_BASE_URL', import.meta.env.VITE_API_BASE_URL),
} as const
