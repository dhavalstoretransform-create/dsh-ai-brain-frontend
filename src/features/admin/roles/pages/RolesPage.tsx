import { Link } from 'react-router-dom'
import { Badge } from '@/components/ui/Badge'
import { EmptyState } from '@/components/ui/EmptyState'
import { ErrorState } from '@/components/ui/ErrorState'
import { PageHeader } from '@/components/ui/PageHeader'
import { Spinner } from '@/components/ui/Spinner'
import { useResource } from '@/hooks/useResource'
import { describeAdminError } from '../../errors'
import { roleLabel } from '../../format'
import { listRoles } from '../api'

/** All roles (roles.read): system roles seeded by the platform, and any custom roles in the database. */
export function RolesPage() {
  const { state, reload } = useResource((signal) => listRoles(signal), 'roles')
  const roles = state.data

  return (
    <div className="space-y-6">
      <PageHeader title="Roles" description="A role is a named set of permissions. Users can hold several roles." />
      {state.status === 'loading' && roles === null && <Spinner label="Loading roles" />}
      {state.status === 'error' && (
        <ErrorState message={describeAdminError(state.error, 'load-roles')} onRetry={state.error.status === 403 ? undefined : reload} />
      )}
      {roles && roles.length === 0 && <EmptyState title="No roles found" />}
      {roles && roles.length > 0 && (
        <ul className="grid gap-4 md:grid-cols-2">
          {roles.map((role) => (
            <li key={role.name} className="flex flex-col rounded-lg border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-center gap-2">
                <Link to={`/admin/roles/${encodeURIComponent(role.name)}`} className="text-base font-semibold text-indigo-700 hover:underline">
                  {roleLabel(role.name)}
                </Link>
                <Badge tone={role.isSystem ? 'indigo' : 'amber'}>{role.isSystem ? 'System' : 'Custom'}</Badge>
              </div>
              <p className="mt-1 font-mono text-xs text-slate-500">{role.name}</p>
              <p className="mt-2 flex-1 text-sm text-slate-600">{role.description || 'No description.'}</p>
              <p className="mt-3 text-sm text-slate-700">
                {role.permissions.length === 1 ? '1 permission' : `${role.permissions.length} permissions`}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
