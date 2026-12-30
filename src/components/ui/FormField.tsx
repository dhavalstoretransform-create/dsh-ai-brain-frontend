import type { ReactNode } from 'react'

interface FormFieldProps {
  /** The control's id. Error and hint text get `${id}-error` and `${id}-hint`, for aria-describedby. */
  id: string
  label: string
  error?: string
  hint?: string
  children: ReactNode
}

/** A label, a control, and a hint or (frontend-written) error below it. */
export function FormField({ id, label, error, hint, children }: FormFieldProps) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-slate-700">
        {label}
      </label>
      {children}
      {hint && !error && (
        <p id={`${id}-hint`} className="mt-1 text-xs text-slate-500">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1 text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  )
}
