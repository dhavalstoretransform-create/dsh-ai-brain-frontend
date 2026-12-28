import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios'
import type { AuthState, AuthUser } from '@/features/authentication/types'
import type { TokenResponse } from '@/services/auth-session'

export function makeUser(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    id: 'user-1',
    email: 'ada@example.com',
    firstName: 'Ada',
    lastName: 'Lovelace',
    isVerified: true,
    lastLoginAt: null,
    roles: ['member'],
    permissions: ['knowledge.read'],
    ...overrides,
  }
}

export function authenticated(overrides: Partial<AuthUser> = {}): AuthState {
  return { status: 'authenticated', user: makeUser(overrides) }
}

export function tokenResponse(accessToken: string): TokenResponse {
  return {
    access_token: accessToken,
    token_type: 'bearer',
    expires_in: 900,
    user: {
      id: 'user-1',
      email: 'ada@example.com',
      first_name: 'Ada',
      last_name: 'Lovelace',
      is_verified: true,
      last_login_at: null,
      roles: ['member'],
      permissions: ['knowledge.read'],
    },
  }
}

/** Build what an axios adapter returns: a response, or a rejected AxiosError for 4xx/5xx. */
export function respond(
  config: InternalAxiosRequestConfig,
  status: number,
  data: unknown = {},
  headers: Record<string, string> = {},
): Promise<AxiosResponse> {
  const response: AxiosResponse = { data, status, statusText: String(status), headers, config }
  if (status >= 400) {
    return Promise.reject(new AxiosError(`HTTP ${status}`, AxiosError.ERR_BAD_REQUEST, config, null, response))
  }
  return Promise.resolve(response)
}
