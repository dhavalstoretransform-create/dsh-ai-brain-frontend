import { createBrowserRouter } from 'react-router-dom'
import { NotFoundPage } from '@/components/common/NotFoundPage'
import { RouteErrorPage } from '@/components/common/RouteErrorPage'
import { AppLayout } from '@/components/layout/AppLayout'
import { ProtectedRoute } from '@/features/authentication/components/ProtectedRoute'
import { LoginPage } from '@/features/authentication/pages/LoginPage'
import { ProfilePage } from '@/features/authentication/pages/ProfilePage'
import { ConversationIndexPage } from '@/features/conversations/pages/ConversationIndexPage'
import { ConversationsPage } from '@/features/conversations/pages/ConversationsPage'
import { DashboardPage } from '@/features/dashboard/pages/DashboardPage'
import { AdminUsagePage } from '@/features/usage/pages/AdminUsagePage'
import { AdminUserUsagePage } from '@/features/usage/pages/AdminUserUsagePage'
import { MyUsagePage } from '@/features/usage/pages/MyUsagePage'
import type { RouteHandle } from '@/components/layout/AppLayout'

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
              // Every signed-in user's own usage: the backend scopes it to the caller.
              { path: 'usage', element: <MyUsagePage /> },
              {
                path: 'admin/usage',
                element: <ProtectedRoute permissions={['usage.read']} />,
                children: [
                  { index: true, element: <AdminUsagePage /> },
                  {
                    path: 'users/:userId',
                    element: <ProtectedRoute permissions={['usage.read', 'users.read']} />,
                    children: [{ index: true, element: <AdminUserUsagePage /> }],
                  },
                ],
              },
              {
                path: 'conversations',
                // Full height under the header, no page padding: the screen manages its own scrolling.
                handle: { fullBleed: true } satisfies RouteHandle,
                element: <ProtectedRoute permissions={['conversations.use']} />,
                children: [
                  {
                    element: <ConversationsPage />,
                    children: [
                      { index: true, element: <ConversationIndexPage /> },
                      {
                        path: ':conversationId',
                        // Loaded on first use: it brings the Markdown renderer, the largest dependency.
                        lazy: async () => ({
                          Component: (await import('@/features/conversations/pages/ConversationDetailPage'))
                            .ConversationDetailPage,
                        }),
                      },
                    ],
                  },
                ],
              },
            ],
          },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
])
