import { Link } from 'react-router-dom'
import { Badge } from '@/components/ui/Badge'
import { ErrorState } from '@/components/ui/ErrorState'
import { PageHeader } from '@/components/ui/PageHeader'
import { Spinner } from '@/components/ui/Spinner'
import { StatCard } from '@/components/ui/StatCard'
import { useAuth } from '@/features/authentication/auth-context'
import { getAdminSummary } from '@/features/usage/api'
import { presetRange } from '@/features/usage/series'
import { useResource } from '@/hooks/useResource'
import { formatDate, formatDateTime } from '@/utils/format-time'
import { describeAdminError } from '../errors'
import { fullName, roleLabel } from '../format'
import { listRoles } from '../roles/api'
import { Fact, Section } from '../users/components/Section'
import { RoleBadges, StatusBadge } from '../users/components/UserBadges'
import { listUsers } from '../users/api'

const NEWEST = 5
const USAGE_DAYS = 30
const count = (value: number) => new Intl.NumberFormat().format(value)

/**
 * Administration overview (users.read). Every figure comes from a backend endpoint; sections the
 * backend cannot supply yet (MFA adoption, activity history) say so instead of showing made-up numbers.
 */
export function OverviewPage() {
  const { state: auth, hasPermission } = useAuth()
  const canReadRoles = hasPermission('roles.read')
  const canReadUsage = hasPermission('usage.read')

  const users = useResource(async (signal) => {
    const [all, active, inactive] = await Promise.all([
      listUsers({ page: 1, pageSize: NEWEST }, signal),
      listUsers({ page: 1, pageSize: 1, isActive: true }, signal),
      listUsers({ page: 1, pageSize: 1, isActive: false }, signal),
    ])
    return { total: all.total, newest: all.items, active: active.total, inactive: inactive.total }
  }, 'users')
  const roles = useResource((signal) => (canReadRoles ? listRoles(signal) : Promise.resolve(null)), String(canReadRoles))
  const usage = useResource(
    (signal) => (canReadUsage ? getAdminSummary({ ...presetRange(USAGE_DAYS), purpose: 'all' }, signal) : Promise.resolve(null)),
    String(canReadUsage),
  )

  if (auth.status !== 'authenticated') return null
  const me = auth.user
  const u = users.state.data

  return (
    <div className="space-y-8">
      <PageHeader title="Administration" description="Accounts, roles and security across the platform." />

      <section aria-label="Accounts" className="space-y-3">
        {users.state.status === 'error' && (
          <ErrorState message={describeAdminError(users.state.error, 'load-users')} onRetry={users.reload} />
        )}
        {!u && users.state.status === 'loading' && <Spinner label="Loading account figures" />}
        {u && (
          <dl className="grid gap-4 sm:grid-cols-3">
            <StatCard label="Total users" value={count(u.total)} />
            <StatCard label="Active users" value={count(u.active)} hint="Can sign in" />
            <StatCard label="Inactive users" value={count(u.inactive)} hint="Deactivated accounts" />
          </dl>
        )}
        {canReadUsage && usage.state.data && (
          <dl className="grid gap-4 sm:grid-cols-3">
            <StatCard
              label={`Assistant users, last ${USAGE_DAYS} days`}
              value={count(usage.state.data.activeUsers)}
              hint="Users who made at least one assistant request"
            />
            <StatCard label={`Assistant requests, last ${USAGE_DAYS} days`} value={count(usage.state.data.totals.requests.total)} />
          </dl>
        )}
        {canReadUsage && usage.state.status === 'error' && (
          <ErrorState message="Usage figures could not be loaded." onRetry={usage.reload} />
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section
          title="Newest accounts"
          actions={
            <Link to="/admin/users" className="text-sm font-medium text-indigo-700">
              All users
            </Link>
          }
        >
          {u && u.newest.length === 0 && <p className="text-sm text-slate-600">No users yet.</p>}
          {u && u.newest.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {u.newest.map((user) => (
                <li key={user.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <Link to={`/admin/users/${encodeURIComponent(user.id)}`} className="text-sm font-medium text-indigo-700 hover:underline">
                      {fullName(user)}
                    </Link>
                    <p className="text-xs text-slate-500">Created {formatDate(user.createdAt)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <RoleBadges roles={user.roles} />
                    <StatusBadge active={user.isActive} />
                  </div>
                </li>
              ))}
            </ul>
          )}
          {!u && users.state.status === 'loading' && <Spinner label="Loading newest accounts" />}
          <p className="mt-3 text-xs text-slate-500">A full activity history is not available from the backend yet.</p>
        </Section>

        <Section title="Security">
          <dl className="grid gap-4 sm:grid-cols-2">
            <Fact label="Your last sign-in">{me.lastLoginAt ? formatDateTime(me.lastLoginAt) : 'Not recorded'}</Fact>
            <Fact label="Your email verified">{me.isVerified ? 'Yes' : 'No'}</Fact>
            <Fact label="Inactive accounts">{u ? count(u.inactive) : '…'}</Fact>
            <Fact label="Accounts using multi-factor authentication">
              <Badge tone="amber">Not available yet</Badge>
            </Fact>
          </dl>
          <p className="mt-3 text-xs text-slate-500">
            Sessions use short-lived access tokens and an HttpOnly refresh cookie. Deactivating a user signs them out everywhere.
          </p>
        </Section>
      </div>

      {canReadRoles && (
        <Section
          title="Roles"
          actions={
            <Link to="/admin/roles" className="text-sm font-medium text-indigo-700">
              Manage roles
            </Link>
          }
        >
          {roles.state.status === 'error' && (
            <ErrorState message={describeAdminError(roles.state.error, 'load-roles')} onRetry={roles.reload} />
          )}
          {roles.state.data ? (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {roles.state.data.map((role) => (
                <li key={role.name} className="rounded-md border border-slate-200 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <Link to={`/admin/roles/${encodeURIComponent(role.name)}`} className="text-sm font-medium text-indigo-700 hover:underline">
                      {roleLabel(role.name)}
                    </Link>
                    <Badge tone={role.isSystem ? 'indigo' : 'amber'}>{role.isSystem ? 'System' : 'Custom'}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {role.permissions.length === 1 ? '1 permission' : `${role.permissions.length} permissions`}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            roles.state.status === 'loading' && <Spinner label="Loading roles" />
          )}
        </Section>
      )}
    </div>
  )
}
