import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { ErrorState } from '@/components/ui/ErrorState'
import { PageHeader } from '@/components/ui/PageHeader'
import { Spinner } from '@/components/ui/Spinner'
import { useToast } from '@/components/ui/toast-context'
import { useAuth } from '@/features/authentication/auth-context'
import { useResource } from '@/hooks/useResource'
import { diffPermissions, roleLock } from '../../access'
import { describeAdminError, resyncAfterForbidden } from '../../errors'
import { roleLabel } from '../../format'
import type { Role } from '../../types'
import { Section } from '../../users/components/Section'
import { listRoles, setRolePermissions } from '../api'
import { groupByModule, knownPermissions } from '../permissions'

const LOCK_TEXT = {
  super_admin: "The super admin role's permissions are fixed and cannot be changed.",
  held: 'You hold this role, so you cannot change its permissions.',
} as const

interface EditorProps {
  role: Role
  allCodes: string[]
  actorPermissions: readonly string[]
  editable: boolean
  onSaved: () => void
}

/**
 * Permission checkboxes for one role, grouped by module. A permission the signed-in user does not
 * hold cannot be granted or removed (the backend refuses it), so its box is disabled.
 */
function PermissionEditor({ role, allCodes, actorPermissions, editable, onSaved }: EditorProps) {
  const toast = useToast()
  const [selected, setSelected] = useState<Set<string>>(() => new Set(role.permissions))
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { added, removed } = diffPermissions(role.permissions, selected)
  const changed = added.length > 0 || removed.length > 0

  function toggle(code: string, checked: boolean) {
    setSelected((current) => {
      const next = new Set(current)
      if (checked) next.add(code)
      else next.delete(code)
      return next
    })
  }

  async function save() {
    setBusy(true)
    setError(null)
    try {
      await setRolePermissions(role.name, [...selected].sort())
      setConfirming(false)
      toast.show('Permissions updated.')
      onSaved()
    } catch (failure) {
      setError(describeAdminError(failure, 'save-permissions'))
      resyncAfterForbidden(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section title="Permissions">
      <div className="space-y-6">
        {groupByModule(allCodes).map((group) => (
          <fieldset key={group.module}>
            <legend className="text-sm font-semibold text-slate-900">{group.label}</legend>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              {group.codes.map((code) => {
                const held = actorPermissions.includes(code)
                return (
                  <Checkbox
                    key={code}
                    label={<span className="font-mono text-xs">{code}</span>}
                    hint={editable && !held ? 'You do not hold this permission' : undefined}
                    checked={selected.has(code)}
                    disabled={!editable || !held || busy}
                    onChange={(event) => toggle(code, event.target.checked)}
                  />
                )
              })}
            </div>
          </fieldset>
        ))}
      </div>
      {editable && (
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={() => setSelected(new Set(role.permissions))} disabled={!changed || busy}>
            Reset
          </Button>
          <Button onClick={() => setConfirming(true)} disabled={!changed || busy}>
            Save permissions
          </Button>
        </div>
      )}
      {confirming && (
        <ConfirmDialog
          title={`Change permissions of ${roleLabel(role.name)}?`}
          confirmLabel="Change permissions"
          busyLabel="Saving…"
          busy={busy}
          error={error}
          onConfirm={save}
          onCancel={() => {
            setConfirming(false)
            setError(null)
          }}
        >
          <ul className="list-disc space-y-1 pl-5">
            {added.length > 0 && <li>Grant: {added.join(', ')}</li>}
            {removed.length > 0 && <li>Remove: {removed.join(', ')}</li>}
          </ul>
          <p className="mt-2">This changes access for every user who holds this role.</p>
        </ConfirmDialog>
      )}
    </Section>
  )
}

/** One role (roles.read); its permissions can be changed with roles.manage, within the backend's rules. */
export function RoleDetailPage() {
  const { roleName = '' } = useParams()
  const { state: auth, hasPermission } = useAuth()
  const { state, reload } = useResource((signal) => listRoles(signal), 'roles')

  if (auth.status !== 'authenticated') return null
  if (state.status === 'error' && state.data === null) {
    return (
      <ErrorState message={describeAdminError(state.error, 'load-roles')} onRetry={state.error.status === 403 ? undefined : reload} />
    )
  }
  const roles = state.data
  if (!roles) return <Spinner label="Loading role" />

  const role = roles.find((candidate) => candidate.name === roleName)
  if (!role) {
    return (
      <div className="space-y-4">
        <ErrorState message="This role was not found." />
        <Link to="/admin/roles" className="text-sm font-medium text-indigo-700">
          Back to roles
        </Link>
      </div>
    )
  }

  const lock = roleLock(role, auth.user.roles)
  const canManage = hasPermission('roles.manage')
  const editable = canManage && lock === null

  return (
    <div className="space-y-6">
      <PageHeader title={roleLabel(role.name)} description={role.description || 'No description.'} />
      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
        <Badge tone={role.isSystem ? 'indigo' : 'amber'}>{role.isSystem ? 'System role' : 'Custom role'}</Badge>
        <span className="font-mono text-xs">{role.name}</span>
        <span>· {role.permissions.length === 1 ? '1 permission' : `${role.permissions.length} permissions`}</span>
      </div>
      {state.status === 'error' && <ErrorState message={describeAdminError(state.error, 'load-roles')} onRetry={reload} />}
      {canManage && lock && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">{LOCK_TEXT[lock]}</p>}
      <PermissionEditor
        key={`${role.name}|${role.permissions.join(',')}`}
        role={role}
        allCodes={knownPermissions(roles)}
        actorPermissions={auth.user.permissions}
        editable={editable}
        onSaved={reload}
      />
    </div>
  )
}
