import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { confirmChallengeEnrollment, type MfaEnrollment, startChallengeEnrollment } from '../api'
import { describeMfaError, type MfaFailure } from '../errors'
import { EnrollmentForm } from './EnrollmentForm'
import { FormAlert } from './FormAlert'
import { RecoveryCodes } from './RecoveryCodes'
import { StepHeading } from './StepHeading'

interface EnrollStepProps {
  challengeToken: string
  /** Back to the password form, with the reason if the step ended by itself. */
  onRestart: (message?: string) => void
}

/**
 * First sign-in of an account that must use multi-factor authentication: explain, show the key, take
 * the first code, show the recovery codes, and only then open the app. The key is requested by a
 * click, not on display, because every request replaces the previous key.
 */
export function EnrollStep({ challengeToken, onRestart }: EnrollStepProps) {
  const [enrollment, setEnrollment] = useState<MfaEnrollment | null>(null)
  const [completed, setCompleted] = useState<{ recoveryCodes: string[]; finish: () => void } | null>(null)
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)

  async function start() {
    setBusy(true)
    setError(undefined)
    try {
      setEnrollment(await startChallengeEnrollment(challengeToken))
    } catch (failure) {
      const { restart, message } = describeMfaError(failure, 'sign-in')
      if (restart) onRestart(message)
      else setError(message)
    } finally {
      setBusy(false)
    }
  }

  async function confirm(code: string): Promise<MfaFailure | null> {
    try {
      const result = await confirmChallengeEnrollment(challengeToken, code)
      if (result.recoveryCodes.length === 0) result.finish() // nothing to show
      else setCompleted(result)
      setEnrollment(null) // the key is no longer needed
      return null
    } catch (failure) {
      const result = describeMfaError(failure, 'sign-in')
      if (!result.restart) return result
      onRestart(result.message)
      return null
    }
  }

  if (completed) {
    return (
      <RecoveryCodes
        codes={completed.recoveryCodes}
        level={1}
        continueLabel="Continue to DSH AI Brain"
        onDone={completed.finish}
      />
    )
  }
  if (enrollment) {
    return (
      <EnrollmentForm
        enrollment={enrollment}
        level={1}
        cancelLabel="Back to sign in"
        onCancel={() => onRestart()}
        onConfirm={confirm}
      />
    )
  }
  return (
    <div className="space-y-4">
      <StepHeading level={1}>Set up multi-factor authentication</StepHeading>
      <p className="text-sm text-slate-600">
        Your password was accepted. Your account also needs a code from an authenticator app each time you sign in. Have
        your phone ready: setting it up takes about a minute.
      </p>
      <FormAlert message={error} />
      <div className="flex flex-col gap-2 sm:flex-row-reverse">
        <Button className="sm:flex-1" disabled={busy} onClick={start}>
          {busy ? 'Preparing…' : 'Start set-up'}
        </Button>
        <Button variant="secondary" className="sm:flex-1" disabled={busy} onClick={() => onRestart()}>
          Back to sign in
        </Button>
      </div>
    </div>
  )
}
