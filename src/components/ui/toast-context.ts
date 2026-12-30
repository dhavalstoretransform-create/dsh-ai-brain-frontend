import { createContext, useContext } from 'react'

export type ToastTone = 'success' | 'error'

export interface ToastContextValue {
  /** Show a short, frontend-written message. Never pass backend text or personal data. */
  show: (message: string, tone?: ToastTone) => void
}

export const ToastContext = createContext<ToastContextValue | null>(null)

export function useToast(): ToastContextValue {
  const value = useContext(ToastContext)
  if (!value) throw new Error('useToast must be used inside <ToastProvider>')
  return value
}
