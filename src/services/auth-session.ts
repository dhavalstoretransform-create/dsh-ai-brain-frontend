/**
 * Session handling shared by the API client and the AuthProvider.
 *
 * - The refresh token lives in an HttpOnly cookie set by the backend. JavaScript never
 *   sees it; it is only sent to `/api/v1/auth/*` because of the cookie's Path.
 * - The access token is kept in memory (`auth-token.ts`), never in localStorage or
 *   sessionStorage. A page reload restores it by calling `refreshSession()`.
 * - Only one refresh runs at a time: concurrent callers share one in-flight request,
 *   and the Web Locks API serialises refreshes across browser tabs. Without this, two
 *   refreshes would present the same refresh token and the backend's reuse detection
 *   would (correctly) end the session.
 */
import axios from 'axios'
import { toApiError, ApiError } from './api-error'
import { API_V1_URL } from './api-paths'
import { setAccessToken } from './auth-token'

export const CSRF_HEADER = 'X-CSRF-Protection'
const REFRESH_LOCK = 'dsh-ai-brain:auth-refresh'

/** User as returned by the backend (`CurrentUserResponse`). */
export interface SessionUser {
  id: string
  email: string
  first_name: string
  last_name: string
  is_verified: boolean
  last_login_at: string | null
  roles: string[]
  permissions: string[]
}

export interface TokenResponse {
  access_token: string
  token_type: 'bearer'
  expires_in: number
  user: SessionUser
}

export type SessionEvent = { type: 'refreshed'; session: TokenResponse } | { type: 'expired' }

/**
 * Client for the cookie-based auth endpoints only: it sends credentials (the refresh
 * cookie) and the CSRF header, and has no 401-refresh interceptor, so it cannot loop.
 */
export const authClient = axios.create({
  baseURL: API_V1_URL,
  timeout: 15_000,
  withCredentials: true,
  headers: { Accept: 'application/json', [CSRF_HEADER]: '1' },
})

authClient.interceptors.response.use(
  (response) => response,
  (error: unknown) => Promise.reject(toApiError(error)),
)

const listeners = new Set<(event: SessionEvent) => void>()

export function onSessionEvent(listener: (event: SessionEvent) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function emit(event: SessionEvent): void {
  for (const listener of listeners) listener(event)
}

function withCrossTabLock<T>(task: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  return locks?.request ? locks.request(REFRESH_LOCK, task) : task()
}

let inflight: Promise<TokenResponse> | null = null

/** Exchange the refresh cookie for a new access token (and a rotated cookie). */
export function refreshSession(): Promise<TokenResponse> {
  inflight ??= withCrossTabLock(async () => {
    const { data } = await authClient.post<TokenResponse>('/auth/refresh')
    return data
  })
    .then((session) => {
      setAccessToken(session.access_token)
      emit({ type: 'refreshed', session })
      return session
    })
    .catch((error: unknown) => {
      const apiError = toApiError(error)
      // Only a definite "no valid session" ends the session; a network blip does not.
      if (apiError.status === 401) {
        setAccessToken(null)
        emit({ type: 'expired' })
      }
      throw apiError
    })
    .finally(() => {
      inflight = null
    })
  return inflight
}

export async function loginRequest(email: string, password: string): Promise<TokenResponse> {
  const { data } = await authClient.post<TokenResponse>('/auth/login', { email, password })
  setAccessToken(data.access_token)
  return data
}

/** End the session on the server. Local state is cleared even if the server is unreachable. */
export async function logoutRequest(): Promise<void> {
  try {
    await authClient.post('/auth/logout')
  } catch (error) {
    if (!(error instanceof ApiError)) throw error
  } finally {
    setAccessToken(null)
  }
}
