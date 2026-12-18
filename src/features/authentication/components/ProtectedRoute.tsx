import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../auth-context'
import type { Role } from '../types'

interface ProtectedRouteProps {
  /** If given, the user needs at least one of these roles. */
  roles?: Role[]
}

/**
 * Route guard for UX only: it hides screens the user cannot use. The backend
 * enforces every permission independently on each API call.
 */
export function ProtectedRoute({ roles }: ProtectedRouteProps) {
  const { state } = useAuth()
  const location = useLocation()

  if (state.status === 'loading') {
    return (
      <p role="status" className="p-6 text-sm text-slate-600">
        Loading…
      </p>
    )
  }

  if (state.status === 'anonymous') {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }

  if (roles && !roles.some((role) => state.user.roles.includes(role))) {
    return (
      <section className="p-6">
        <h1 className="text-lg font-semibold text-slate-900">Access denied</h1>
        <p className="mt-1 text-sm text-slate-600">You do not have permission to view this page.</p>
      </section>
    )
  }

  return <Outlet />
}
