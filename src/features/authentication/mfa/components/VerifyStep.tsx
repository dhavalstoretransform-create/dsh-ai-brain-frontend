import { type FormEvent, useEffect, useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { fieldAria } from '@/components/ui/field-aria'
import { FormField } from '@/components/ui/FormField'
import { Input } from '@/components/ui/Input'
import { type MfaMethod, verifyChallenge } from '../api'
import {
  CODE_FORMAT_ERROR,
  describeMfaError,
  type MfaFailure,
  parseRecoveryCode,
  parseTotpCode,
  RECOVERY_FORMAT_ERROR,
} from '../errors'
import { CodeField } from './CodeField'
import { FormAlert } from './FormAlert'

interface VerifyStepProps {
  challengeToken: string
  /** Back to the password form, with the reason if the step ended by itself. */
  onRestart: (message?: string) => void
}

/** Second sign-in step: an authenticator code, or a recovery code instead. */
export function VerifyStep({ challengeToken, onRestart }: VerifyStepProps) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [method, setMethod] = useState<MfaMethod>('code')
  const [value, setValue] = useState('')
  const [failure, setFailure] = useState<MfaFailure | null>(null)
  const [busy, setBusy] = useState(false)
  const usingCode = method === 'code'

  useEffect(() => input.current?.focus(), [method])

  function switchMethod() {
    setMethod(usingCode ? 'recovery_code' : 'code')
    setValue('')
    setFailure(null)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const parsed = usingCode ? parseTotpCode(value) : parseRecoveryCode(value)
    if (!parsed) {
      setFailure({ field: method, message: usingCode ? CODE_FORMAT_ERROR : RECOVERY_FORMAT_ERROR })
      input.current?.focus()
      return
    }
    setBusy(true)
    setFailure(null)
    try {
      await verifyChallenge(challengeToken, method, parsed) // on success the login page moves on
    } catch (error) {
      const result = describeMfaError(error, 'sign-in')
      if (result.restart) {
        onRestart(result.message)
        return
      }
      setBusy(false)
      setFailure(result)
      setValue('')
      input.current?.focus()
    }
  }

  const fieldError = failure?.field ? failure.message : undefined
  return (
    <form className="space-y-4" onSubmit={submit} noValidate>
      <div>
        <h1 className="text-xl font-semibold text-slate-900">
          {usingCode ? 'Enter your authenticator code' : 'Enter a recovery code'}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {usingCode
            ? 'Your password was accepted. To finish signing in, enter the 6-digit code from your authenticator app.'
            : 'Use one of the recovery codes you saved when you set up multi-factor authentication. Each code works only once.'}
        </p>
      </div>
      <FormAlert message={failure && !failure.field ? failure.message : undefined} />
      {usingCode ? (
        <CodeField id={id} ref={input} value={value} error={fieldError} onChange={setValue} />
      ) : (
        <FormField id={id} label="Recovery code" hint="For example: abcde-12345" error={fieldError}>
          <Input
            id={id}
            ref={input}
            type="text"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={32}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            className="font-mono"
            {...fieldAria(id, fieldError, true)}
          />
        </FormField>
      )}
      <Button type="submit" className="w-full" disabled={busy}>
        {busy ? 'Checking…' : 'Verify and sign in'}
      </Button>
      <div className="flex flex-wrap justify-between gap-x-4 gap-y-2 text-sm">
        <button
          type="button"
          disabled={busy}
          onClick={switchMethod}
          className="font-medium text-indigo-700 hover:text-indigo-600"
        >
          {usingCode ? 'Use a recovery code' : 'Use an authenticator code'}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => onRestart()}
          className="text-slate-700 hover:text-slate-900"
        >
          Back to sign in
        </button>
      </div>
    </form>
  )
}
