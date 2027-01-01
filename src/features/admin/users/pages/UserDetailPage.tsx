import { Link, useParams } from 'react-router-dom'
import { ErrorState } from '@/components/ui/ErrorState'
import { PageHeader } from '@/components/ui/PageHeader'
import { Spinner } from '@/components/ui/Spinner'
import { useAuth } from '@/features/authentication/auth-context'
import { useResource } from '@/hooks/useResource'
import { formatDateTime } from '@/utils/format-time'
import { canManageUser, permissionsOf } from '../../access'
import { describeAdminError } from '../../errors'
import { fullName } from '../../format'
import { listRoles } from '../../roles/api'
import { getUser } from '../api'
import { MfaSection } from '../components/MfaSection'
import { ProfileSection } from '../components/ProfileSection'
import { RolesSection } from '../components/RolesSection'
import { Fact, Section } from '../components/Section'
import { StatusSection } from '../components/StatusSection'
import { StatusBadge } from '../components/UserBadges'

const SELF_LOCK = 'You cannot change your own roles or account status.'
const SCOPE_LOCK = 'This user has permissions you do not hold, so you cannot change this account.'

/**
 * One user (users.read). Each change is a separate request with its own confirmation; what the
 * signed-in user may change is worked out here only to disable controls; the backend decides.
 */
export function UserDetailPage() {
  const { userId = '' } = useParams()
  const { state: auth, hasPermission } = useAuth()
  const canReadRoles = hasPermission('roles.read')
  const user = useResource((signal) => getUser(userId, signal), userId)
  const roles = useResource((signal) => (canReadRoles ? listRoles(signal) : Promise.resolve(null)), String(canReadRoles))

  if (auth.status !== 'authenticated') return null
  const actor = auth.user

  if (user.state.status === 'error' && user.state.data === null) {
    const status = user.state.error.status
    return (
      <div className="space-y-4">
        <ErrorState
          message={describeAdminError(user.state.error, 'load-user')}
          onRetry={status === 403 || status === 404 ? undefined : user.reload}
        />
        <Link to="/admin/users" className="text-sm font-medium text-indigo-700">
          Back to users
        </Link>
      </div>
    )
  }
  const data = user.state.data
  if (!data) return <Spinner label="Loading user" />

  const roleList = roles.state.data ?? null
  const isSelf = actor.id === data.id
  const manageable = canManageUser(actor.permissions, roleList ? permissionsOf(data.roles, roleList) : null)
  const lock = isSelf ? SELF_LOCK : manageable ? undefined : SCOPE_LOCK
  // Re-mount the editable sections when the server copy changes, so they start from fresh values.
  const version = `${data.id}|${data.updatedAt}|${data.roles.join(',')}|${data.isActive}`

  return (
    <div className="space-y-6">
      <PageHeader
        title={fullName(data)}
        description={data.email}
        actions={
          hasPermission('usage.read') && (
            <Link
              to={`/admin/usage/users/${encodeURIComponent(data.id)}`}
              className="inline-flex items-center rounded-md bg-white px-3 py-2 text-sm font-semibold text-slate-900 ring-1 ring-inset ring-slate-300 hover:bg-slate-50"
            >
              View usage
            </Link>
          )
        }
      />
      {user.state.status === 'error' && (
        <ErrorState message={describeAdminError(user.state.error, 'load-user')} onRetry={user.reload} />
      )}
      {!manageable && !isSelf && (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">{SCOPE_LOCK}</p>
      )}
      {roles.state.status === 'error' && (
        <ErrorState message={describeAdminError(roles.state.error, 'load-roles')} onRetry={roles.reload} />
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <ProfileSection
            key={`profile-${version}`}
            user={data}
            isSelf={isSelf}
            canEdit={hasPermission('users.update') && manageable}
            onSaved={user.reload}
          />
          <RolesSection
            key={`roles-${version}`}
            user={data}
            roles={roleList}
            actorPermissions={actor.permissions}
            canEdit={hasPermission('users.update') && manageable && !isSelf}
            lockedReason={lock ?? (hasPermission('users.update') ? undefined : 'You do not have permission to change roles.')}
            onSaved={user.reload}
          />
        </div>
        <div className="space-y-6">
          <StatusSection
            key={`status-${version}`}
            user={data}
            canEdit={hasPermission('users.deactivate') && manageable && !isSelf}
            lockedReason={lock}
            onSaved={user.reload}
          />
          {data.mfaEnabled && hasPermission('users.mfa_reset') && manageable && !isSelf && (
            <MfaSection user={data} onSaved={user.reload} />
          )}
          <Section title="Details">
            <dl className="space-y-4">
              <Fact label="Status">
                <StatusBadge active={data.isActive} />
              </Fact>
              <Fact label="Last sign-in">{data.lastLoginAt ? formatDateTime(data.lastLoginAt) : 'Never'}</Fact>
              <Fact label="Created">{formatDateTime(data.createdAt)}</Fact>
              <Fact label="Last updated">{formatDateTime(data.updatedAt)}</Fact>
              <Fact label="Multi-factor authentication">
                {data.mfaEnabled === undefined ? 'Not available on this platform yet' : data.mfaEnabled ? 'On' : 'Off'}
              </Fact>
              <Fact label="User ID">
                <span className="font-mono text-xs">{data.id}</span>
              </Fact>
            </dl>
          </Section>
        </div>
      </div>
    </div>
  )
}
