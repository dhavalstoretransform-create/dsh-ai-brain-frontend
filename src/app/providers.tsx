import type { ReactNode } from 'react'
import { ToastProvider } from '@/components/ui/ToastProvider'
import { AuthProvider } from '@/features/authentication/AuthProvider'

/** App-wide context providers, in one place. */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <ToastProvider>{children}</ToastProvider>
    </AuthProvider>
  )
}
