import { apiClient } from '@/services/api-client'
import { loginRequest, logoutRequest, refreshSession, type SessionUser } from '@/services/auth-session'
import type { AuthUser, MfaChallenge } from './types'

export function toAuthUser(user: SessionUser): AuthUser {
  return {
    id: user.id,
    email: user.email,
    firstName: user.first_name,
    lastName: user.last_name,
    isVerified: user.is_verified,
    lastLoginAt: user.last_login_at,
    roles: user.roles,
    permissions: user.permissions,
  }
}

/** Check the password: the signed-in user, or the multi-factor step that must come first. */
export async function login(email: string, password: string): Promise<AuthUser | MfaChallenge> {
  const result = await loginRequest(email, password)
  if ('challenge_token' in result) {
    return { kind: result.status === 'mfa_required' ? 'verify' : 'enroll', challengeToken: result.challenge_token }
  }
  return toAuthUser(result.user)
}

/** Restore the session from the HttpOnly refresh cookie (e.g. after a page reload). */
export async function restoreSession(): Promise<AuthUser> {
  const session = await refreshSession()
  return toAuthUser(session.user)
}

/**
 * The signed-in user as the backend sees them now (`GET /auth/me`). Roles and permissions
 * are read from the database on every call, so this reflects changes made since sign-in.
 * Goes through `apiClient`, so an expired access token is refreshed and the call retried.
 */
export async function fetchCurrentUser(signal?: AbortSignal): Promise<AuthUser> {
  const { data } = await apiClient.get<SessionUser>('/auth/me', { signal })
  return toAuthUser(data)
}

export async function logout(): Promise<void> {
  await logoutRequest()
}
