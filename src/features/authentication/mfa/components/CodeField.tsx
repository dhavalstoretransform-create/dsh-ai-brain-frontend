import type { Ref } from 'react'
import { FormField } from '@/components/ui/FormField'
import { fieldAria } from '@/components/ui/field-aria'
import { Input } from '@/components/ui/Input'

interface CodeFieldProps {
  id: string
  label?: string
  hint?: string
  value: string
  error?: string
  ref?: Ref<HTMLInputElement>
  onChange: (value: string) => void
}

/** The six-digit authenticator code. Phones show the number pad and can fill it in. */
export function CodeField({ id, label = 'Authenticator code', hint, value, error, ref, onChange }: CodeFieldProps) {
  return (
    <FormField id={id} label={label} hint={hint} error={error}>
      <Input
        id={id}
        ref={ref}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={10}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="font-mono tracking-widest"
        {...fieldAria(id, error, Boolean(hint))}
      />
    </FormField>
  )
}
