import { type FormEvent, useId, useState } from 'react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { ErrorState } from '@/components/ui/ErrorState'
import { fieldAria } from '@/components/ui/field-aria'
import { FormField } from '@/components/ui/FormField'
import { Input } from '@/components/ui/Input'
import { Spinner } from '@/components/ui/Spinner'
import { useResource } from '@/hooks/useResource'
import {
  confirmEnrollment,
  disableMfa,
  getMfaStatus,
  type MfaEnrollment,
  regenerateRecoveryCodes,
  startEnrollment,
} from '../api'
import { CODE_FORMAT_ERROR, describeMfaError, type MfaFailure, parseTotpCode } from '../errors'
import { CodeField } from './CodeField'
import { EnrollmentForm } from './EnrollmentForm'
import { FormAlert } from './FormAlert'
import { RecoveryCodes } from './RecoveryCodes'
import { StepHeading } from './StepHeading'

type Action = 'set-up' | 'replace' | 'recovery-codes' | 'turn-off'

type View =
  | { name: 'status'; notice?: string }
  | { name: 'confirm'; action: Action }
  | { name: 'enroll'; enrollment: MfaEnrollment }
  | { name: 'codes'; codes: string[] }

const ACTIONS: Record<Action, { title: string; text: string; submit: string; password: boolean; code: boolean }> = {
  'set-up': {
    title: 'Set up multi-factor authentication',
    text: 'Enter your password to start. Your other devices will be signed out when you finish.',
    submit: 'Continue',
    password: true,
    code: false,
  },
  replace: {
    title: 'Use a different authenticator app',
    text: 'Your current app keeps working until the new one is confirmed. You will get new recovery codes, and your other devices will be signed out.',
    submit: 'Continue',
    password: true,
    code: true,
  },
  'recovery-codes': {
    title: 'Get new recovery codes',
    text: 'All of your current recovery codes will stop working.',
    submit: 'Get new codes',
    password: false,
    code: true,
  },
  'turn-off': {
    title: 'Turn off multi-factor authentication',
    text: 'Your account will be protected by your password only.',
    submit: 'Turn off',
    password: true,
    code: true,
  },
}

interface ConfirmFormProps {
  action: Action
  onCancel: () => void
  /** Returns what went wrong, or null when the step is finished. */
  onSubmit: (password: string, code: string) => Promise<MfaFailure | null>
}

/** Ask again for the password and/or a current code before a change. */
function ConfirmForm({ action, onCancel, onSubmit }: ConfirmFormProps) {
  const details = ACTIONS[action]
  const ids = { password: useId(), code: useId() }
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [failure, setFailure] = useState<MfaFailure | null>(null)
  const [busy, setBusy] = useState(false)
  const passwordError = failure?.field === 'password' ? failure.message : undefined

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const parsed = details.code ? parseTotpCode(code) : ''
    if (details.password && !password) {
      setFailure({ field: 'password', message: 'Enter your password.' })
      return
    }
    if (parsed === null) {
      setFailure({ field: 'code', message: CODE_FORMAT_ERROR })
      return
    }
    setBusy(true)
    setFailure(null)
    const result = await onSubmit(password, parsed)
    if (!result) return // the parent has moved on
    setBusy(false)
    setFailure(result)
    setPassword('')
    setCode('')
  }

  return (
    <form className="max-w-md space-y-4" onSubmit={submit} noValidate>
      <StepHeading level={2}>{details.title}</StepHeading>
      <p className="text-sm text-slate-600">{details.text}</p>
      <FormAlert message={failure && !failure.field ? failure.message : undefined} />
      {details.password && (
        <FormField id={ids.password} label="Your password" error={passwordError}>
          <Input
            id={ids.password}
            type="password"
            autoComplete="current-password"
            maxLength={128}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            {...fieldAria(ids.password, passwordError)}
          />
        </FormField>
      )}
      {details.code && (
        <CodeField
          id={ids.code}
          label="Current authenticator code"
          value={code}
          error={failure?.field === 'code' ? failure.message : undefined}
          onChange={setCode}
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant={action === 'turn-off' ? 'danger' : 'primary'} disabled={busy}>
          {busy ? 'Please wait…' : details.submit}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

/** Your own multi-factor authentication, on the profile page. The backend decides what is allowed. */
export function AccountSecurity() {
  const status = useResource(getMfaStatus, 'mfa')
  const [view, setView] = useState<View>({ name: 'status' })
  const mfa = status.state.data

  // A backend without multi-factor authentication has nothing to manage.
  if (status.state.status === 'error' && status.state.error.status === 404) return null

  function showStatus(notice?: string) {
    setView({ name: 'status', notice })
    status.reload()
  }

  async function attempt(task: () => Promise<void>): Promise<MfaFailure | null> {
    try {
      await task()
      return null
    } catch (error) {
      return describeMfaError(error, 'account')
    }
  }

  const run = (action: Action) => (password: string, code: string) =>
    attempt(async () => {
      if (action === 'recovery-codes') setView({ name: 'codes', codes: await regenerateRecoveryCodes(code) })
      else if (action === 'turn-off') {
        await disableMfa(password, code)
        showStatus('Multi-factor authentication is off.')
      } else setView({ name: 'enroll', enrollment: await startEnrollment(password, code || undefined) })
    })

  return (
    <section
      aria-label="Multi-factor authentication"
      className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm"
    >
      {view.name === 'confirm' && (
        <ConfirmForm
          key={view.action}
          action={view.action}
          onCancel={() => setView({ name: 'status' })}
          onSubmit={run(view.action)}
        />
      )}
      {view.name === 'enroll' && (
        <div className="max-w-md">
          <EnrollmentForm
            enrollment={view.enrollment}
            level={2}
            cancelLabel="Cancel"
            onCancel={() => setView({ name: 'status' })}
            onConfirm={(code) => attempt(async () => setView({ name: 'codes', codes: await confirmEnrollment(code) }))}
          />
        </div>
      )}
      {view.name === 'codes' && (
        <div className="max-w-md">
          <RecoveryCodes
            codes={view.codes}
            level={2}
            continueLabel="Done"
            onDone={() => showStatus('Your new recovery codes are active.')}
          />
        </div>
      )}
      {view.name === 'status' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-base font-semibold text-slate-900">Multi-factor authentication</h2>
            {mfa && <Badge tone={mfa.enabled ? 'green' : 'neutral'}>{mfa.enabled ? 'On' : 'Off'}</Badge>}
          </div>
          {view.notice && (
            <p role="status" className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">
              {view.notice}
            </p>
          )}
          {status.state.status === 'error' && (
            <ErrorState message={describeMfaError(status.state.error, 'account').message} onRetry={status.reload} />
          )}
          {!mfa && status.state.status === 'loading' && <Spinner label="Loading your security settings" />}
          {mfa && (
            <>
              <p className="text-sm text-slate-600">
                {mfa.enabled
                  ? 'You enter a code from your authenticator app each time you sign in.'
                  : 'Add a code from an authenticator app to your sign-in, so a stolen password is not enough.'}
                {mfa.required && ' Your role requires it, so it cannot be turned off.'}
              </p>
              {mfa.enabled && (
                <p className={`text-sm ${mfa.recoveryCodesRemaining <= 2 ? 'text-amber-800' : 'text-slate-600'}`}>
                  Unused recovery codes: {mfa.recoveryCodesRemaining}.
                  {mfa.recoveryCodesRemaining <= 2 && ' Get new ones before you run out.'}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {!mfa.enabled && <Button onClick={() => setView({ name: 'confirm', action: 'set-up' })}>Set up</Button>}
                {mfa.enabled && (
                  <>
                    <Button variant="secondary" onClick={() => setView({ name: 'confirm', action: 'recovery-codes' })}>
                      Get new recovery codes
                    </Button>
                    <Button variant="secondary" onClick={() => setView({ name: 'confirm', action: 'replace' })}>
                      Use a different app
                    </Button>
                  </>
                )}
                {mfa.enabled && !mfa.required && (
                  <Button variant="danger" onClick={() => setView({ name: 'confirm', action: 'turn-off' })}>
                    Turn off
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  )
}
