/**
 * In-memory access token holder used by the API client.
 *
 * The access token is deliberately NOT stored in localStorage/sessionStorage
 * (readable by any injected script). The refresh token will live in an
 * httpOnly cookie set by the backend in the authentication stage.
 */

let accessToken: string | null = null

export function getAccessToken(): string | null {
  return accessToken
}

export function setAccessToken(token: string | null): void {
  accessToken = token
}
