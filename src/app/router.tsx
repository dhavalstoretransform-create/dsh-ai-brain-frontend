import { createBrowserRouter } from 'react-router-dom'
import { NotFoundPage } from '@/components/common/NotFoundPage'
import { RouteErrorPage } from '@/components/common/RouteErrorPage'
import { AppLayout, type RouteHandle } from '@/components/layout/AppLayout'
import { ADMIN_CRUMB, ROLES_CRUMB, USERS_CRUMB } from '@/components/layout/navigation'
import { OverviewPage } from '@/features/admin/overview/OverviewPage'
import { RoleDetailPage } from '@/features/admin/roles/pages/RoleDetailPage'
import { RolesPage } from '@/features/admin/roles/pages/RolesPage'
import { UserCreatePage } from '@/features/admin/users/pages/UserCreatePage'
import { UserDetailPage } from '@/features/admin/users/pages/UserDetailPage'
import { UsersPage } from '@/features/admin/users/pages/UsersPage'
import { ProtectedRoute } from '@/features/authentication/components/ProtectedRoute'
import { LoginPage } from '@/features/authentication/pages/LoginPage'
import { ProfilePage } from '@/features/authentication/pages/ProfilePage'
import { ConversationIndexPage } from '@/features/conversations/pages/ConversationIndexPage'
import { ConversationsPage } from '@/features/conversations/pages/ConversationsPage'
import { DashboardPage } from '@/features/dashboard/pages/DashboardPage'
import { AdminUsagePage } from '@/features/usage/pages/AdminUsagePage'
import { AdminUserUsagePage } from '@/features/usage/pages/AdminUserUsagePage'
import { MyUsagePage } from '@/features/usage/pages/MyUsagePage'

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
                path: 'admin',
                element: <ProtectedRoute permissions={['users.read']} />,
                children: [{ index: true, element: <OverviewPage /> }],
              },
              {
                path: 'admin/users',
                element: <ProtectedRoute permissions={['users.read']} />,
                children: [
                  {
                    index: true,
                    handle: { crumbs: [ADMIN_CRUMB, { label: 'Users' }] } satisfies RouteHandle,
                    element: <UsersPage />,
                  },
                  {
                    path: 'new',
                    handle: { crumbs: [ADMIN_CRUMB, USERS_CRUMB, { label: 'New user' }] } satisfies RouteHandle,
                    element: <ProtectedRoute permissions={['users.create']} />,
                    children: [{ index: true, element: <UserCreatePage /> }],
                  },
                  {
                    path: ':userId',
                    handle: { crumbs: [ADMIN_CRUMB, USERS_CRUMB, { label: 'User details' }] } satisfies RouteHandle,
                    element: <UserDetailPage />,
                  },
                ],
              },
              {
                path: 'admin/roles',
                element: <ProtectedRoute permissions={['roles.read']} />,
                children: [
                  {
                    index: true,
                    handle: { crumbs: [ADMIN_CRUMB, { label: 'Roles' }] } satisfies RouteHandle,
                    element: <RolesPage />,
                  },
                  {
                    path: ':roleName',
                    handle: { crumbs: [ADMIN_CRUMB, ROLES_CRUMB, { label: 'Role details' }] } satisfies RouteHandle,
                    element: <RoleDetailPage />,
                  },
                ],
              },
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
