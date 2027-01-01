import { type FormEvent, useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/Button'
import type { MfaEnrollment } from '../api'
import { CODE_FORMAT_ERROR, type MfaFailure, parseTotpCode } from '../errors'
import { CodeField } from './CodeField'
import { CopyButton } from './CopyButton'
import { FormAlert } from './FormAlert'
import { QrCode } from './QrCode'
import { StepHeading } from './StepHeading'

interface EnrollmentFormProps {
  enrollment: MfaEnrollment
  level: 1 | 2
  cancelLabel: string
  onCancel: () => void
  /** Confirm the code. Returns what went wrong, or null when the step is finished. */
  onConfirm: (code: string) => Promise<MfaFailure | null>
}

/** Add the key to an authenticator app (QR code or by hand), then prove it with the first code. */
export function EnrollmentForm({ enrollment, level, cancelLabel, onCancel, onConfirm }: EnrollmentFormProps) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [code, setCode] = useState('')
  const [failure, setFailure] = useState<MfaFailure | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const parsed = parseTotpCode(code)
    if (!parsed) {
      setFailure({ field: 'code', message: CODE_FORMAT_ERROR })
      input.current?.focus()
      return
    }
    setBusy(true)
    setFailure(null)
    const result = await onConfirm(parsed)
    if (!result) return // the parent has moved on
    setBusy(false)
    setFailure(result)
    setCode('')
    input.current?.focus()
  }

  return (
    <form className="space-y-4" onSubmit={submit} noValidate>
      <StepHeading level={level}>Set up your authenticator app</StepHeading>
      <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600">
        <li>Open an authenticator app, such as Google Authenticator, Microsoft Authenticator or 1Password.</li>
        <li>Add an account by scanning this QR code.</li>
        <li>Enter the 6-digit code the app shows.</li>
      </ol>
      <QrCode value={enrollment.otpauthUri} label="QR code for your authenticator app" />
      <div className="space-y-2 rounded-md bg-slate-50 p-3 ring-1 ring-slate-200">
        <p className="text-sm text-slate-600">
          Can&apos;t scan it? Enter this key in the app by hand, as a time-based key:
        </p>
        <p data-testid="manual-key" className="break-words font-mono text-sm text-slate-900">
          {enrollment.secret.match(/.{1,4}/g)?.join(' ')}
        </p>
        <CopyButton text={enrollment.secret} label="Copy key" />
      </div>
      <FormAlert message={failure && !failure.field ? failure.message : undefined} />
      <CodeField
        id={id}
        ref={input}
        value={code}
        error={failure?.field ? failure.message : undefined}
        onChange={setCode}
      />
      <div className="flex flex-col gap-2 sm:flex-row-reverse">
        <Button type="submit" className="sm:flex-1" disabled={busy}>
          {busy ? 'Checking…' : 'Confirm'}
        </Button>
        <Button variant="secondary" className="sm:flex-1" disabled={busy} onClick={onCancel}>
          {cancelLabel}
        </Button>
      </div>
    </form>
  )
}
