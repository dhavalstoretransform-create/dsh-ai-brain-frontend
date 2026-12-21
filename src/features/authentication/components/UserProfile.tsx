import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { useAuth } from '../auth-context'

function formatRole(role: string): string {
  return role.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

export function UserProfile() {
  const { state, signOut } = useAuth()
  const navigate = useNavigate()
  const [signingOut, setSigningOut] = useState(false)

  if (state.status !== 'authenticated') return null
  const { user } = state

  async function handleSignOut() {
    setSigningOut(true)
    await signOut()
    navigate('/login', { replace: true, state: { reason: 'signed_out' } })
  }

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            {user.firstName} {user.lastName}
          </h1>
          <p className="mt-1 text-sm text-slate-600">{user.email}</p>
        </div>
        <Button variant="secondary" onClick={handleSignOut} disabled={signingOut}>
          {signingOut ? 'Signing out…' : 'Sign out'}
        </Button>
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
