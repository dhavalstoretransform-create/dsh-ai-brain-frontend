import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../auth-context'
import type { SignedOutReason } from '../types'

interface ProtectedRouteProps {
  /** If given, the user needs every one of these permissions (e.g. "users.read"). */
  permissions?: string[]
}

export interface LoginRedirectState {
  from?: string
  reason?: SignedOutReason
}

/**
 * Route guard for UX only: it hides screens the user cannot use. The backend
 * enforces every permission independently on each API call.
 */
export function ProtectedRoute({ permissions }: ProtectedRouteProps) {
  const { state, hasPermission } = useAuth()
  const location = useLocation()

  if (state.status === 'loading') {
    return (
      <p role="status" className="p-6 text-sm text-slate-600">
        Loading…
      </p>
    )
  }

  if (state.status === 'anonymous') {
    const redirect: LoginRedirectState = { from: location.pathname, reason: state.reason }
    return <Navigate to="/login" replace state={redirect} />
  }

  if (permissions && !hasPermission(...permissions)) {
    return (
      <section className="p-6">
        <h1 className="text-lg font-semibold text-slate-900">Access denied</h1>
        <p className="mt-1 text-sm text-slate-600">You do not have permission to view this page.</p>
      </section>
    )
  }

  return <Outlet />
}
