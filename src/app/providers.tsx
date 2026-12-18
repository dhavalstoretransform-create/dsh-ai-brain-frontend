import type { ReactNode } from 'react'
import { AuthProvider } from '@/features/authentication/AuthProvider'

/** App-wide context providers, in one place. */
export function Providers({ children }: { children: ReactNode }) {
  return <AuthProvider>{children}</AuthProvider>
}
