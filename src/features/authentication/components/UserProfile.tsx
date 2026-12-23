import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { ApiError } from '@/services/api-error'
import { fetchCurrentUser } from '../api'
import { useAuth } from '../auth-context'
import type { AuthUser } from '../types'

type ProfileState =
  | { status: 'loading' }
  | { status: 'loaded'; user: AuthUser }
  | { status: 'error'; message: string }

function formatRole(role: string): string {
  return role.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

/** Only messages written by the frontend are shown; backend text is never displayed. */
function describeError(error: unknown): string {
  if (error instanceof ApiError && (error.kind === 'network' || error.kind === 'timeout')) return error.message
  return 'Your profile could not be loaded. Please try again.'
}

/**
 * Shows the signed-in user as the backend reports them now (`GET /auth/me`), not the copy
 * kept since sign-in. If the session has ended, the API client reports it and the route
 * guard sends the user to the login page.
 */
export function UserProfile() {
  const { state, signOut } = useAuth()
  const navigate = useNavigate()
  const [signingOut, setSigningOut] = useState(false)
  const [profile, setProfile] = useState<ProfileState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const signedIn = state.status === 'authenticated'

  useEffect(() => {
    if (!signedIn) return
    const controller = new AbortController()
    fetchCurrentUser(controller.signal)
      .then((user) => setProfile({ status: 'loaded', user }))
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.kind === 'cancelled') return
        setProfile({ status: 'error', message: describeError(error) })
      })
    return () => controller.abort()
  }, [signedIn, attempt])

  const retry = useCallback(() => {
    setProfile({ status: 'loading' })
    setAttempt((count) => count + 1)
  }, [])

  if (!signedIn) return null

  async function handleSignOut() {
    setSigningOut(true)
    await signOut()
    navigate('/login', { replace: true, state: { reason: 'signed_out' } })
  }

  const signOutButton = (
    <Button variant="secondary" onClick={handleSignOut} disabled={signingOut}>
      {signingOut ? 'Signing out…' : 'Sign out'}
    </Button>
  )

  if (profile.status === 'loading') {
    return (
      <p role="status" className="p-6 text-sm text-slate-600">
        Loading your profile…
      </p>
    )
  }

  if (profile.status === 'error') {
    return (
      <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {profile.message}
        </p>
        <div className="mt-4 flex gap-2">
          <Button onClick={retry}>Try again</Button>
          {signOutButton}
        </div>
      </section>
    )
  }

  const { user } = profile
  const fullName = [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">{fullName}</h1>
          <p className="mt-1 text-sm text-slate-600">{user.email}</p>
        </div>
        {signOutButton}
      </div>

      <dl className="mt-6 grid gap-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="font-medium text-slate-700">Roles</dt>
          <dd className="mt-1 text-slate-900">{user.roles.map(formatRole).join(', ') || 'None'}</dd>
        </div>
        <div>
          <dt className="font-medium text-slate-700">Last sign-in</dt>
          <dd className="mt-1 text-slate-900">
            {user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString() : 'First sign-in'}
          </dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="font-medium text-slate-700">Permissions</dt>
          <dd className="mt-1 flex flex-wrap gap-1.5">
            {user.permissions.length === 0 && <span className="text-slate-600">None</span>}
            {user.permissions.map((permission) => (
              <span key={permission} className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700">
                {permission}
              </span>
            ))}
          </dd>
        </div>
      </dl>
    </section>
  )
}
