import { Link, Outlet, useNavigate } from 'react-router-dom'
import { useAuth } from '@/features/authentication/auth-context'

export function AppLayout() {
  const { state, signOut } = useAuth()
  const navigate = useNavigate()

  async function handleSignOut() {
    await signOut()
    navigate('/login', { replace: true, state: { reason: 'signed_out' } })
  }

  return (
    <div className="min-h-svh bg-slate-50 text-slate-900">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:rounded focus:bg-white focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link to="/" className="font-semibold text-slate-900">
            DSH AI Brain
          </Link>
          {state.status === 'authenticated' && (
            <nav aria-label="Account" className="flex items-center gap-4 text-sm">
              <Link to="/profile" className="text-slate-700 hover:text-slate-900">
                {state.user.firstName}
              </Link>
              <button type="button" onClick={handleSignOut} className="text-slate-700 hover:text-slate-900">
                Sign out
              </button>
            </nav>
          )}
        </div>
      </header>
      <main id="main" className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <Outlet />
      </main>
    </div>
  )
}
