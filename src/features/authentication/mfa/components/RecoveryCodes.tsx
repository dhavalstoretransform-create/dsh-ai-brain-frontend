import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { CopyButton } from './CopyButton'
import { StepHeading } from './StepHeading'

interface RecoveryCodesProps {
  codes: string[]
  level: 1 | 2
  continueLabel: string
  onDone: () => void
}

/**
 * New recovery codes, shown this once: the backend keeps only hashes. The user confirms having saved
 * them before going on. They exist only on this screen: not stored, not logged.
 */
export function RecoveryCodes({ codes, level, continueLabel, onDone }: RecoveryCodesProps) {
  const [saved, setSaved] = useState(false)
  return (
    <div className="space-y-4">
      <StepHeading level={level}>Save your recovery codes</StepHeading>
      <p className="text-sm text-slate-600">
        If you lose your phone, a recovery code lets you sign in instead of an authenticator code. Each one works only
        once. Keep them somewhere safe, such as a password manager: they will not be shown again.
      </p>
      <ul
        aria-label="Recovery codes"
        className="grid grid-cols-1 gap-x-6 gap-y-2 rounded-md bg-slate-50 p-4 font-mono text-sm text-slate-900 ring-1 ring-slate-200 min-[22rem]:grid-cols-2"
      >
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <CopyButton text={codes.join('\n')} label="Copy codes" />
      <Checkbox
        label="I have saved these recovery codes"
        checked={saved}
        onChange={(event) => setSaved(event.target.checked)}
      />
      <Button className="w-full sm:w-auto" disabled={!saved} onClick={onDone}>
        {continueLabel}
      </Button>
    </div>
  )
}
