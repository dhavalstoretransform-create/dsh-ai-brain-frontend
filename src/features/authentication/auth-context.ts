import { createContext, useContext } from 'react'
import type { AuthState, MfaChallenge } from './types'

export interface AuthContextValue {
  state: AuthState
  /**
   * Resolves with null when signed in, or with the multi-factor challenge to pass first (the user is
   * still signed out). Rejects with an ApiError (e.g. invalid credentials, rate limited).
   */
  signIn: (email: string, password: string) => Promise<MfaChallenge | null>
  signOut: () => Promise<void>
  /** UX helper: true if the signed-in user holds every listed permission. Not a security check. */
  hasPermission: (...codes: string[]) => boolean
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>')
  return value
}
