import { createBrowserRouter } from 'react-router-dom'
import { NotFoundPage } from '@/components/common/NotFoundPage'
import { RouteErrorPage } from '@/components/common/RouteErrorPage'
import { AppLayout } from '@/components/layout/AppLayout'
import { ProtectedRoute } from '@/features/authentication/components/ProtectedRoute'
import { LoginPage } from '@/features/authentication/pages/LoginPage'
import { ProfilePage } from '@/features/authentication/pages/ProfilePage'
import { DashboardPage } from '@/features/dashboard/pages/DashboardPage'

/**
 * Route table. Screens that need a permission get their own guard, e.g.
 *   { element: <ProtectedRoute permissions={['users.read']} />, children: [...] }
 * Guards are for UX only; the backend checks every request.
 */
export const router = createBrowserRouter([
  {
    element: <AppLayout />,
    // Catches failures in the layout itself, so it cannot rely on the layout's frame.
    errorElement: <RouteErrorPage fullPage />,
    children: [
      {
        // Catches failures in a screen while keeping the header and sign-out available.
        errorElement: <RouteErrorPage />,
        children: [
          { path: 'login', element: <LoginPage /> },
          {
            element: <ProtectedRoute />,
            children: [
              { index: true, element: <DashboardPage /> },
              { path: 'profile', element: <ProfilePage /> },
            ],
          },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
])
