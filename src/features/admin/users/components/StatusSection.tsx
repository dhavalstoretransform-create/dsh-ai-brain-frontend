import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { useToast } from '@/components/ui/toast-context'
import { describeAdminError, resyncAfterForbidden } from '../../errors'
import { fullName } from '../../format'
import type { AdminUser } from '../../types'
import { setUserStatus } from '../api'
import { Section } from './Section'
import { StatusBadge } from './UserBadges'

interface StatusSectionProps {
  user: AdminUser
  canEdit: boolean
  lockedReason?: string
  onSaved: () => void
}

/** Activate or deactivate the account, after confirmation. Users are never deleted. */
export function StatusSection({ user, canEdit, lockedReason, onSaved }: StatusSectionProps) {
  const toast = useToast()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const deactivate = user.isActive

  async function save() {
    setBusy(true)
    setError(null)
    try {
      await setUserStatus(user.id, !user.isActive)
      setConfirming(false)
      toast.show(deactivate ? 'User deactivated.' : 'User activated.')
      onSaved()
    } catch (failure) {
      setError(describeAdminError(failure, 'set-status'))
      resyncAfterForbidden(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section title="Account status">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <StatusBadge active={user.isActive} />
          <p className="text-sm text-slate-600">
            {user.isActive ? 'This user can sign in.' : 'This user cannot sign in.'}
          </p>
          {!canEdit && lockedReason && <p className="text-sm text-slate-600">{lockedReason}</p>}
        </div>
        {canEdit && (
          <Button variant={deactivate ? 'danger' : 'secondary'} onClick={() => setConfirming(true)}>
            {deactivate ? 'Deactivate user' : 'Activate user'}
          </Button>
        )}
      </div>
      {confirming && (
        <ConfirmDialog
          title={deactivate ? `Deactivate ${fullName(user)}?` : `Activate ${fullName(user)}?`}
          confirmLabel={deactivate ? 'Deactivate' : 'Activate'}
          busyLabel="Saving…"
          tone={deactivate ? 'danger' : 'primary'}
          busy={busy}
          error={error}
          onConfirm={save}
          onCancel={() => {
            setConfirming(false)
            setError(null)
          }}
        >
          {deactivate
            ? 'They will be signed out everywhere and will not be able to sign in until the account is activated again.'
            : 'They will be able to sign in again with their existing password.'}
        </ConfirmDialog>
      )}
    </Section>
  )
}
