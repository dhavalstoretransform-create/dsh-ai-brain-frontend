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

/** Why the user is signed out, so the login page can say so. */
export type SignedOutReason = 'expired' | 'signed_out'

export type AuthState =
  | { status: 'loading'; user: null }
  | { status: 'anonymous'; user: null; reason?: SignedOutReason }
  | { status: 'authenticated'; user: AuthUser }
