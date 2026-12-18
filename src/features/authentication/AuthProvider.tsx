import { type ReactNode, useCallback, useMemo, useState } from 'react'
import { setAccessToken } from '@/services/auth-token'
import { AuthContext, type AuthContextValue } from './auth-context'
import type { AuthState } from './types'

/**
 * Holds the signed-in user. Sign-in/refresh calls are added in the
 * authentication stage; until then every visitor is anonymous.
 * `initialState` exists for tests.
 */
export function AuthProvider({ children, initialState }: { children: ReactNode; initialState?: AuthState }) {
  const [state, setState] = useState<AuthState>(initialState ?? { status: 'anonymous', user: null })

  const signOut = useCallback(() => {
    setAccessToken(null)
    setState({ status: 'anonymous', user: null })
  }, [])

  const value = useMemo<AuthContextValue>(() => ({ state, signOut }), [state, signOut])
  return <AuthContext value={value}>{children}</AuthContext>
}
