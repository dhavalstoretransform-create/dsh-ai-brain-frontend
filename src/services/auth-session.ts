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
 * - A correct password is not always a session: an account that needs multi-factor
 *   authentication gets a short-lived challenge token instead. It is returned to the login
 *   page and sent only in the body of the `/auth/mfa/challenge` endpoints; it is never stored
 *   as the access token, so it can never be sent as a bearer token.
 */
import axios from 'axios'
import { toApiError, ApiError } from './api-error'
import { API_V1_URL } from './api-paths'
import { getAccessToken, setAccessToken } from './auth-token'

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
  /** Sent by backends with multi-factor authentication; absent from older ones. */
  mfa_required?: boolean
  mfa_enabled?: boolean
  mfa_verified?: boolean
}

export interface TokenResponse {
  status?: 'ok'
  access_token: string
  token_type: 'bearer'
  expires_in: number
  user: SessionUser
}

/** Answer to a correct password when the account needs another step: there is no session yet. */
export interface MfaChallengeResponse {
  status: 'mfa_required' | 'mfa_enrollment_required'
  challenge_token: string
  expires_in: number
}

export type SessionEvent =
  | { type: 'refreshed'; session: TokenResponse }
  /** A sign-in finished after its multi-factor step. */
  | { type: 'signed_in'; session: TokenResponse }
  | { type: 'expired' }
  /** The backend refused the session because it has not passed a needed multi-factor step. */
  | { type: 'mfa_required' }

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

/**
 * The one place that turns a response into a session. Anything that is not clearly a complete
 * session is refused, so a challenge (or an unexpected answer) can never count as signed in.
 */
function adoptSession(data: unknown): TokenResponse {
  const session = data as Partial<TokenResponse> | null
  const user = session?.user
  const needsMfa = Boolean(user?.mfa_required || user?.mfa_enabled) && user?.mfa_verified === false
  const complete =
    typeof session === 'object' &&
    session !== null &&
    (session.status === undefined || session.status === 'ok') &&
    typeof session.access_token === 'string' &&
    session.access_token !== '' &&
    typeof user === 'object' &&
    user !== null &&
    !needsMfa
  if (!complete) {
    throw new ApiError({
      kind: 'unknown',
      code: 'unexpected_response',
      message: 'The server sent an unexpected response.',
    })
  }
  setAccessToken(session.access_token!)
  return session as TokenResponse
}

/** Tell the app that a multi-factor sign-in is finished. The access token is already in place. */
export function announceSignIn(session: TokenResponse): void {
  emit({ type: 'signed_in', session })
}

/**
 * The backend answered `mfa_required` to a request sent with `sentWith`: that session cannot be used
 * until the user signs in again with their second factor. Ignored if the session has changed since.
 */
export function endSessionNeedingMfa(sentWith: string | null): void {
  if (!sentWith || sentWith !== getAccessToken()) return
  setAccessToken(null)
  emit({ type: 'mfa_required' })
}

function withCrossTabLock<T>(task: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  return locks?.request ? locks.request(REFRESH_LOCK, task) : task()
}

let inflight: Promise<TokenResponse> | null = null

/** Exchange the refresh cookie for a new access token (and a rotated cookie). */
export function refreshSession(): Promise<TokenResponse> {
  inflight ??= withCrossTabLock(async () => {
    const { data } = await authClient.post<unknown>('/auth/refresh')
    return data
  })
    .then((data) => {
      const session = adoptSession(data)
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

function isMfaChallenge(data: unknown): data is MfaChallengeResponse {
  if (typeof data !== 'object' || data === null) return false
  const { status, challenge_token: token } = data as Partial<MfaChallengeResponse>
  return (status === 'mfa_required' || status === 'mfa_enrollment_required') && typeof token === 'string' && token !== ''
}

/** Check the password. Returns a session, or the multi-factor challenge that must be passed first. */
export async function loginRequest(email: string, password: string): Promise<TokenResponse | MfaChallengeResponse> {
  const { data } = await authClient.post<unknown>('/auth/login', { email, password })
  setAccessToken(null) // whatever the answer is, a previous session's token is no longer wanted
  return isMfaChallenge(data) ? data : adoptSession(data)
}

/** Second sign-in step: an authenticator code or a recovery code (exactly one). */
export async function verifyMfaChallengeRequest(
  challengeToken: string,
  answer: { code: string } | { recovery_code: string },
): Promise<TokenResponse> {
  const { data } = await authClient.post<unknown>('/auth/mfa/challenge', { challenge_token: challengeToken, ...answer })
  return adoptSession(data)
}

export interface MfaEnrollmentResponse {
  secret: string
  otpauth_uri: string
  expires_in: number
}

/** Each call makes a new secret and discards the previous one: call it once per set-up. */
export async function startMfaEnrollmentChallengeRequest(challengeToken: string): Promise<MfaEnrollmentResponse> {
  const { data } = await authClient.post<MfaEnrollmentResponse>('/auth/mfa/challenge/enrollment', {
    challenge_token: challengeToken,
  })
  return data
}

export async function confirmMfaEnrollmentChallengeRequest(
  challengeToken: string,
  code: string,
): Promise<{ session: TokenResponse; recoveryCodes: string[] }> {
  const { data } = await authClient.post<unknown>('/auth/mfa/challenge/enrollment/confirm', {
    challenge_token: challengeToken,
    code,
  })
  const session = adoptSession(data)
  const { recovery_codes: codes } = data as { recovery_codes?: unknown }
  return { session, recoveryCodes: Array.isArray(codes) ? codes.filter((c): c is string => typeof c === 'string') : [] }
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
