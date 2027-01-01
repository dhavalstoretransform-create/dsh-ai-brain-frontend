import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { onSessionEvent } from '@/services/auth-session'
import { login, logout, restoreSession, toAuthUser } from './api'
import { AuthContext, type AuthContextValue } from './auth-context'
import type { AuthState } from './types'

/**
 * Holds the signed-in user.
 *
 * - On mount it tries to restore the session from the HttpOnly refresh cookie.
 * - It follows session events from the API client: a background refresh updates the user,
 *   and an expired session signs the user out with reason "expired". A multi-factor sign-in also
 *   arrives as an event, only after the backend has created the session: a challenge never changes
 *   the state from anonymous.
 *
 * `initialState` exists for tests; when given, no session restore is attempted.
 */
export function AuthProvider({ children, initialState }: { children: ReactNode; initialState?: AuthState }) {
  const [state, setState] = useState<AuthState>(initialState ?? { status: 'loading', user: null })
  const restoreOnMount = useRef(initialState === undefined)

  useEffect(() => {
    const unsubscribe = onSessionEvent((event) => {
      if (event.type === 'refreshed' || event.type === 'signed_in') {
        setState({ status: 'authenticated', user: toAuthUser(event.session.user) })
      } else if (event.type === 'mfa_required') {
        setState({ status: 'anonymous', user: null, reason: 'mfa_required' })
      } else {
        setState((previous) =>
          previous.status === 'authenticated'
            ? { status: 'anonymous', user: null, reason: 'expired' }
            : { status: 'anonymous', user: null },
        )
      }
    })
    if (restoreOnMount.current) {
      // Concurrent calls (e.g. React StrictMode) share one refresh request.
      restoreSession().catch(() => {
        setState((previous) => (previous.status === 'loading' ? { status: 'anonymous', user: null } : previous))
      })
    }
    return unsubscribe
  }, [])

  const signIn = useCallback(async (email: string, password: string) => {
    const result = await login(email, password)
    if ('challengeToken' in result) return result
    setState({ status: 'authenticated', user: result })
    return null
  }, [])

  const signOut = useCallback(async () => {
    await logout()
    setState({ status: 'anonymous', user: null, reason: 'signed_out' })
  }, [])

  const hasPermission = useCallback(
    (...codes: string[]) =>
      state.status === 'authenticated' && codes.every((code) => state.user.permissions.includes(code)),
    [state],
  )

  const value = useMemo<AuthContextValue>(
    () => ({ state, signIn, signOut, hasPermission }),
    [state, signIn, signOut, hasPermission],
  )
  return <AuthContext value={value}>{children}</AuthContext>
}
