import type { Ref, SelectHTMLAttributes } from 'react'
import { fieldClass } from './Input'

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  ref?: Ref<HTMLSelectElement>
}

/** Native select with the shared field style. Pair it with a <label htmlFor>. */
export function Select({ className = '', ...props }: SelectProps) {
  return <select className={`${fieldClass} pr-8 ${className}`} {...props} />
}
