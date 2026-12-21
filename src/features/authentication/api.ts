import { loginRequest, logoutRequest, refreshSession, type SessionUser } from '@/services/auth-session'
import type { AuthUser } from './types'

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

export async function login(email: string, password: string): Promise<AuthUser> {
  const session = await loginRequest(email, password)
  return toAuthUser(session.user)
}

/** Restore the session from the HttpOnly refresh cookie (e.g. after a page reload). */
export async function restoreSession(): Promise<AuthUser> {
  const session = await refreshSession()
  return toAuthUser(session.user)
}

export async function logout(): Promise<void> {
  await logoutRequest()
}
