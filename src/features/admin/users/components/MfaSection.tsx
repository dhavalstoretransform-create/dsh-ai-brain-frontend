import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { useToast } from '@/components/ui/toast-context'
import { describeAdminError, resyncAfterForbidden } from '../../errors'
import { fullName } from '../../format'
import type { AdminUser } from '../../types'
import { resetUserMfa } from '../api'
import { Section } from './Section'

/** Remove a user's authenticator (users.mfa_reset), for someone who lost their phone and recovery codes. */
export function MfaSection({ user, onSaved }: { user: AdminUser; onSaved: () => void }) {
  const toast = useToast()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function reset() {
    setBusy(true)
    setError(null)
    try {
      await resetUserMfa(user.id)
      setConfirming(false)
      toast.show('Multi-factor authentication was reset.')
      onSaved()
    } catch (failure) {
      setError(describeAdminError(failure, 'reset-mfa'))
      resyncAfterForbidden(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section title="Multi-factor authentication">
      <div className="space-y-3">
        <p className="text-sm text-slate-600">
          Reset it only if this user has lost both their authenticator app and their recovery codes.
        </p>
        <Button variant="danger" onClick={() => setConfirming(true)}>
          Reset MFA
        </Button>
      </div>
      {confirming && (
        <ConfirmDialog
          title={`Reset multi-factor authentication for ${fullName(user)}?`}
          confirmLabel="Reset MFA"
          busyLabel="Resetting…"
          tone="danger"
          busy={busy}
          error={error}
          onConfirm={reset}
          onCancel={() => {
            setConfirming(false)
            setError(null)
          }}
        >
          Make sure the request really comes from this person. Their authenticator and recovery codes will stop working
          and they will be signed out everywhere. If their role requires multi-factor authentication, they set it up
          again the next time they sign in; until then their password alone is enough to do that.
        </ConfirmDialog>
      )}
    </Section>
  )
}
