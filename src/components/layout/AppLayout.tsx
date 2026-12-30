import { useEffect, useId, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useMatches, useNavigate } from 'react-router-dom'
import { Breadcrumbs, type Crumb } from '@/components/ui/Breadcrumbs'
import { IconButton } from '@/components/ui/IconButton'
import { useAuth } from '@/features/authentication/auth-context'
import { visibleSections } from './navigation'

/** Route `handle` values the layout understands. */
export interface RouteHandle {
  /** Fill the height below the header with no page padding (screens that scroll their own panes). */
  fullBleed?: boolean
  /** Breadcrumb trail for the page; the deepest route that sets it wins. Shown when it has 2+ entries. */
  crumbs?: Crumb[]
}

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  `block rounded-md px-3 py-2 text-sm ${
    isActive ? 'bg-indigo-50 font-medium text-indigo-700' : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
  }`

function MainNav({ id }: { id?: string }) {
  const { hasPermission } = useAuth()
  return (
    <nav id={id} aria-label="Main" className="space-y-6 p-3">
      {visibleSections(hasPermission).map((section) => (
        <div key={section.label}>
          <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{section.label}</p>
          <ul className="space-y-0.5">
            {section.items.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} end={item.end} className={navLinkClass}>
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  )
}

export function AppLayout() {
  const { state, signOut } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const matches = useMatches()
  const handles = matches.map((match) => match.handle as RouteHandle | undefined)
  const fullBleed = handles.some((handle) => handle?.fullBleed)
  const crumbs = handles.findLast((handle) => handle?.crumbs)?.crumbs ?? []
  const signedIn = state.status === 'authenticated'

  const [drawerOpen, setDrawerOpen] = useState(false)
  const [drawerPath, setDrawerPath] = useState(location.pathname)
  const drawerId = useId()
  const openButton = useRef<HTMLButtonElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(false)

  // Choosing a link in the drawer closes it (adjusting state while rendering, React's pattern).
  if (drawerPath !== location.pathname) {
    setDrawerPath(location.pathname)
    setDrawerOpen(false)
  }

  useEffect(() => {
    if (drawerOpen) closeButton.current?.focus()
    else if (wasOpen.current) openButton.current?.focus()
    wasOpen.current = drawerOpen
  }, [drawerOpen])

  useEffect(() => {
    if (!drawerOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawerOpen(false)
    }
    const wide = window.matchMedia?.('(min-width: 64rem)')
    const onWide = (event: MediaQueryListEvent) => {
      if (event.matches) setDrawerOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    wide?.addEventListener('change', onWide)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      wide?.removeEventListener('change', onWide)
    }
  }, [drawerOpen])

  async function handleSignOut() {
    await signOut()
    navigate('/login', { replace: true, state: { reason: 'signed_out' } })
  }

  return (
    <div className="flex h-dvh flex-col bg-slate-50 text-slate-900">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <header className="shrink-0 border-b border-slate-200 bg-white">
        <div className="flex h-14 items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            {signedIn && (
              <IconButton
                ref={openButton}
                label="Open navigation"
                className="lg:hidden"
                aria-expanded={drawerOpen}
                aria-controls={drawerOpen ? drawerId : undefined}
                onClick={() => setDrawerOpen(true)}
              >
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="size-5">
                  <path d="M2 4.75A.75.75 0 0 1 2.75 4h14.5a.75.75 0 0 1 0 1.5H2.75A.75.75 0 0 1 2 4.75Zm0 5.25a.75.75 0 0 1 .75-.75h14.5a.75.75 0 0 1 0 1.5H2.75A.75.75 0 0 1 2 10Zm0 5.25a.75.75 0 0 1 .75-.75h14.5a.75.75 0 0 1 0 1.5H2.75a.75.75 0 0 1-.75-.75Z" />
                </svg>
              </IconButton>
            )}
            <Link to="/" className="truncate font-semibold text-slate-900">
              DSH AI Brain
            </Link>
          </div>
          {signedIn && (
            <nav aria-label="Account" className="flex items-center gap-x-4 text-sm">
              <NavLink
                to="/profile"
                className={({ isActive }) =>
                  `max-w-40 truncate ${isActive ? 'font-medium text-indigo-700' : 'text-slate-700 hover:text-slate-900'}`
                }
              >
                {state.user.firstName}
              </NavLink>
              <button type="button" onClick={handleSignOut} className="text-slate-700 hover:text-slate-900">
                Sign out
              </button>
            </nav>
          )}
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {signedIn && (
          <aside aria-label="Sidebar" className="hidden w-56 shrink-0 overflow-y-auto border-r border-slate-200 bg-white lg:block">
            <MainNav />
          </aside>
        )}

        {signedIn && drawerOpen && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <div
              aria-hidden="true"
              data-testid="nav-backdrop"
              className="absolute inset-0 bg-slate-900/40"
              onClick={() => setDrawerOpen(false)}
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Navigation"
              className="absolute inset-y-0 left-0 flex w-[min(18rem,85vw)] flex-col overflow-y-auto bg-white shadow-xl"
            >
              <div className="flex justify-end border-b border-slate-200 p-2">
                <IconButton ref={closeButton} label="Close navigation" onClick={() => setDrawerOpen(false)}>
                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="size-5">
                    <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
                  </svg>
                </IconButton>
              </div>
              <MainNav id={drawerId} />
            </div>
          </div>
        )}

        <main
          id="main"
          inert={drawerOpen}
          className={fullBleed ? 'min-h-0 min-w-0 flex-1' : 'min-w-0 flex-1 overflow-y-auto'}
        >
          {fullBleed ? (
            <Outlet />
          ) : (
            <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
              {crumbs.length > 1 && <Breadcrumbs crumbs={crumbs} />}
              <Outlet />
            </div>
          )}
        </main>
      </div>
    </div>
  )
}
