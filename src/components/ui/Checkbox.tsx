import { type InputHTMLAttributes, type ReactNode, useId } from 'react'

interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: ReactNode
  /** Extra text under the label, linked with aria-describedby. */
  hint?: ReactNode
}

/** A checkbox with its label (and optional hint) laid out together. */
export function Checkbox({ label, hint, id, className = '', ...props }: CheckboxProps) {
  const generated = useId()
  const inputId = id ?? generated
  const hintId = `${inputId}-hint`
  return (
    <div className={`flex items-start gap-3 ${className}`}>
      <input
        id={inputId}
        type="checkbox"
        aria-describedby={hint ? hintId : undefined}
        className="mt-0.5 size-4 shrink-0 rounded border-slate-300 text-indigo-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
        {...props}
      />
      <div className="min-w-0 text-sm">
        <label htmlFor={inputId} className={props.disabled ? 'text-slate-500' : 'text-slate-900'}>
          {label}
        </label>
        {hint && (
          <p id={hintId} className="text-xs text-slate-500">
            {hint}
          </p>
        )}
      </div>
    </div>
  )
}
