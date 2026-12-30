import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { useToast } from '@/components/ui/toast-context'
import { diffPermissions } from '../../access'
import { describeAdminError, resyncAfterForbidden } from '../../errors'
import { fullName, roleLabel } from '../../format'
import type { AdminUser, Role } from '../../types'
import { setUserRoles } from '../api'
import { RolePicker } from './RolePicker'
import { RoleBadges } from './UserBadges'
import { Section } from './Section'

interface RolesSectionProps {
  user: AdminUser
  /** null when the signed-in user cannot read roles: the roles are shown but cannot be changed. */
  roles: Role[] | null
  actorPermissions: readonly string[]
  canEdit: boolean
  /** Why editing is unavailable, when it is. */
  lockedReason?: string
  onSaved: () => void
}

/** The user's roles. Changes are confirmed first, then sent on their own (never with profile fields). */
export function RolesSection({ user, roles, actorPermissions, canEdit, lockedReason, onSaved }: RolesSectionProps) {
  const toast = useToast()
  const [selected, setSelected] = useState<string[]>(user.roles)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { added, removed } = diffPermissions(user.roles, selected)
  const changed = added.length > 0 || removed.length > 0

  async function save() {
    setBusy(true)
    setError(null)
    try {
      await setUserRoles(user.id, [...selected].sort())
      setConfirming(false)
      toast.show('Roles updated.')
      onSaved()
    } catch (failure) {
      setError(describeAdminError(failure, 'save-roles'))
      resyncAfterForbidden(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section title="Roles">
      {roles && canEdit ? (
        <div className="space-y-4">
          <RolePicker
            roles={roles}
            selected={selected}
            onChange={setSelected}
            actorPermissions={actorPermissions}
            legend="Assigned roles"
            error={selected.length === 0 ? 'A user needs at least one role.' : undefined}
          />
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setSelected(user.roles)} disabled={!changed}>
              Reset
            </Button>
            <Button onClick={() => setConfirming(true)} disabled={!changed || selected.length === 0}>
              Save roles
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <RoleBadges roles={user.roles} />
          {lockedReason && <p className="text-sm text-slate-600">{lockedReason}</p>}
        </div>
      )}
      {confirming && (
        <ConfirmDialog
          title={`Change roles for ${fullName(user)}?`}
          confirmLabel="Change roles"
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
            {added.length > 0 && <li>Add: {added.map(roleLabel).join(', ')}</li>}
            {removed.length > 0 && <li>Remove: {removed.map(roleLabel).join(', ')}</li>}
          </ul>
          <p className="mt-2">Their access changes on their next request.</p>
        </ConfirmDialog>
      )}
    </Section>
  )
}
