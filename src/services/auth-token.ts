/**
 * In-memory access token holder used by the API client.
 *
 * The access token is deliberately NOT stored in localStorage/sessionStorage
 * (readable by any injected script). It is lost on reload and restored from the
 * HttpOnly refresh cookie by `refreshSession()` in `auth-session.ts`.
 */

let accessToken: string | null = null

export function getAccessToken(): string | null {
  return accessToken
}

export function setAccessToken(token: string | null): void {
  accessToken = token
}
