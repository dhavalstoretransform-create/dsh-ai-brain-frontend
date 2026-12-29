import { Link, NavLink, Outlet, useMatches, useNavigate } from 'react-router-dom'
import { useAuth } from '@/features/authentication/auth-context'

/** Route `handle` values the layout understands. */
export interface RouteHandle {
  /** Fill the height below the header with no page padding (screens that scroll their own panes). */
  fullBleed?: boolean
}

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  isActive ? 'font-medium text-indigo-700' : 'text-slate-700 hover:text-slate-900'

export function AppLayout() {
  const { state, signOut, hasPermission } = useAuth()
  const navigate = useNavigate()
  const fullBleed = useMatches().some((match) => (match.handle as RouteHandle | undefined)?.fullBleed)

  async function handleSignOut() {
    await signOut()
    navigate('/login', { replace: true, state: { reason: 'signed_out' } })
  }

  return (
    <div className={`bg-slate-50 text-slate-900 ${fullBleed ? 'flex h-dvh flex-col' : 'min-h-svh'}`}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:rounded focus:bg-white focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <header className="shrink-0 border-b border-slate-200 bg-white">
        <div className={`mx-auto flex h-14 items-center justify-between px-4 sm:px-6 ${fullBleed ? '' : 'max-w-5xl'}`}>
          <Link to="/" className="font-semibold text-slate-900">
            DSH AI Brain
          </Link>
          {state.status === 'authenticated' && (
            <nav aria-label="Account" className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 text-sm">
              {hasPermission('conversations.use') && (
                <NavLink to="/conversations" className={navLinkClass}>
                  Conversations
                </NavLink>
              )}
              <NavLink to="/usage" className={navLinkClass}>
                My usage
              </NavLink>
              {hasPermission('usage.read') && (
                <NavLink to="/admin/usage" className={navLinkClass}>
                  Usage
                </NavLink>
              )}
              <NavLink to="/profile" className={navLinkClass}>
                {state.user.firstName}
              </NavLink>
              <button type="button" onClick={handleSignOut} className="text-slate-700 hover:text-slate-900">
                Sign out
              </button>
            </nav>
          )}
        </div>
      </header>
      <main id="main" className={fullBleed ? 'min-h-0 flex-1' : 'mx-auto max-w-5xl px-4 py-8 sm:px-6'}>
        <Outlet />
      </main>
    </div>
  )
}
