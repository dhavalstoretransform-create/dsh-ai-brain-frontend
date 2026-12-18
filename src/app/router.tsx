import { createBrowserRouter } from 'react-router-dom'
import { NotFoundPage } from '@/components/common/NotFoundPage'
import { AppLayout } from '@/components/layout/AppLayout'
import { LoginPage } from '@/features/authentication/pages/LoginPage'
import { DashboardPage } from '@/features/dashboard/pages/DashboardPage'

/**
 * Route table. Future authenticated screens go inside a guard, e.g.
 *   { element: <ProtectedRoute />, children: [{ path: 'chat', element: <ChatPage /> }] }
 *   { element: <ProtectedRoute roles={['admin']} />, children: [...] }
 */
export const router = createBrowserRouter([
  {
    element: <AppLayout />,
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'login', element: <LoginPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])
