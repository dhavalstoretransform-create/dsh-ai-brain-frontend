import type { InputHTMLAttributes, Ref } from 'react'

export const fieldClass =
  'block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 aria-[invalid=true]:border-red-500'

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  ref?: Ref<HTMLInputElement>
}

/** Text input with the shared field style. Pair it with a <label htmlFor>; set aria-invalid for errors. */
export function Input({ className = '', ...props }: InputProps) {
  return <input className={`${fieldClass} ${className}`} {...props} />
}
