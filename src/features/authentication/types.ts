/**
 * Roles and permissions are data from the backend (PostgreSQL), not a fixed list here.
 * The UI uses permissions only to hide what a user cannot use; the backend enforces them.
 */
export interface AuthUser {
  id: string
  email: string
  firstName: string
  lastName: string
  isVerified: boolean
  lastLoginAt: string | null
  roles: string[]
  permissions: string[]
}

/**
 * The password was right, but the account needs another step before there is a session. The token
 * proves only that; it lives in the login page's memory and is useless on any other endpoint.
 */
export interface MfaChallenge {
  kind: 'verify' | 'enroll'
  challengeToken: string
}

/** Why the user is signed out, so the login page can say so. */
export type SignedOutReason = 'expired' | 'signed_out' | 'mfa_required'

export type AuthState =
  | { status: 'loading'; user: null }
  | { status: 'anonymous'; user: null; reason?: SignedOutReason }
  | { status: 'authenticated'; user: AuthUser }
