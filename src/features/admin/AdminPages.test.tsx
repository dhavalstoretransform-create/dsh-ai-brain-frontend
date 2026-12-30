import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppLayout } from '@/components/layout/AppLayout'
import { ADMIN_CRUMB, USERS_CRUMB } from '@/components/layout/navigation'
import { ToastProvider } from '@/components/ui/ToastProvider'
import { AuthProvider } from '@/features/authentication/AuthProvider'
import { ProtectedRoute } from '@/features/authentication/components/ProtectedRoute'
import * as usageApi from '@/features/usage/api'
import { ApiError } from '@/services/api-error'
import * as session from '@/services/auth-session'
import { authenticated } from '@/test/auth-fixtures'
import { OverviewPage } from './overview/OverviewPage'
import * as rolesApi from './roles/api'
import { RoleDetailPage } from './roles/pages/RoleDetailPage'
import { RolesPage } from './roles/pages/RolesPage'
import type { AdminUser, Role } from './types'
import * as usersApi from './users/api'
import { UserCreatePage } from './users/pages/UserCreatePage'
import { UserDetailPage } from './users/pages/UserDetailPage'
import { UsersPage } from './users/pages/UsersPage'

vi.mock('./users/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./users/api')>()),
  listUsers: vi.fn(),
  getUser: vi.fn(),
  createUser: vi.fn(),
  updateProfile: vi.fn(),
  setUserRoles: vi.fn(),
  setUserStatus: vi.fn(),
}))
vi.mock('./roles/api', () => ({ listRoles: vi.fn(), setRolePermissions: vi.fn() }))
vi.mock('@/features/usage/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/usage/api')>()),
  getAdminSummary: vi.fn(),
}))
vi.mock('@/services/auth-session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/auth-session')>()),
  refreshSession: vi.fn(),
}))

const m = vi.mocked
const SECRET = 'BACKEND SECRET TEXT'
const ADMIN_PERMS = ['users.read', 'users.create', 'users.update', 'users.deactivate', 'roles.read', 'conversations.use', 'knowledge.read']
const OWNER_PERMS = [...ADMIN_PERMS, 'roles.manage', 'usage.read', 'knowledge.manage']

const MEMBER_ROLE: Role = { name: 'member', description: 'Member', isSystem: true, permissions: ['knowledge.read', 'conversations.use'] }
const ROLES: Role[] = [
  { name: 'super_admin', description: 'Full access', isSystem: true, permissions: [...OWNER_PERMS, 'system.manage'] },
  { name: 'owner', description: 'Business owner', isSystem: true, permissions: OWNER_PERMS },
  { name: 'admin', description: 'Administrator', isSystem: true, permissions: ADMIN_PERMS },
  MEMBER_ROLE,
  { name: 'reviewer', description: 'Custom reviewer', isSystem: false, permissions: ['knowledge.read'] },
]

function user(overrides: Partial<AdminUser> = {}): AdminUser {
  return {
    id: 'u-2',
    email: 'grace@example.com',
    firstName: 'Grace',
    lastName: 'Hopper',
    isActive: true,
    isVerified: true,
    roles: ['member'],
    lastLoginAt: null,
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-02T10:00:00Z',
    ...overrides,
  }
}

const page = (items: AdminUser[], total = items.length, current = 1) => ({ items, total, page: current, pageSize: 20 })
const httpError = (status: number, details: { field: string; message: string }[] = []) =>
  new ApiError({ kind: 'http', status, code: 'x', message: SECRET, details })

function renderAt(path: string, permissions: string[], roles: string[] = ['admin'], id = 'user-1') {
  const router = createMemoryRouter(
    [
      {
        element: <AppLayout />,
        children: [
          { path: '/', element: <p>Home page</p> },
          { path: 'admin', element: <ProtectedRoute permissions={['users.read']} />, children: [{ index: true, element: <OverviewPage /> }] },
          {
            path: 'admin/users',
            element: <ProtectedRoute permissions={['users.read']} />,
            children: [
              { index: true, element: <UsersPage /> },
              {
                path: 'new',
                handle: { crumbs: [ADMIN_CRUMB, USERS_CRUMB, { label: 'New user' }] },
                element: <ProtectedRoute permissions={['users.create']} />,
                children: [{ index: true, element: <UserCreatePage /> }],
              },
              { path: ':userId', element: <UserDetailPage /> },
            ],
          },
          {
            path: 'admin/roles',
            element: <ProtectedRoute permissions={['roles.read']} />,
            children: [
              { index: true, element: <RolesPage /> },
              { path: ':roleName', element: <RoleDetailPage /> },
            ],
          },
        ],
      },
    ],
    { initialEntries: [path] },
  )
  render(
    <AuthProvider initialState={authenticated({ id, permissions, roles })}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </AuthProvider>,
  )
  return router
}

beforeEach(() => {
  m(usersApi.listUsers).mockResolvedValue(page([user()]))
  m(usersApi.getUser).mockResolvedValue(user())
  m(rolesApi.listRoles).mockResolvedValue(ROLES)
  m(session.refreshSession).mockResolvedValue(undefined as never)
  m(usageApi.getAdminSummary).mockResolvedValue({
    timezone: 'UTC',
    range: { startDate: '2026-12-01', endDate: '2026-12-30' },
    totals: {
      requests: { total: 42, succeeded: 40, failed: 2, cancelled: 0, unknownOutcome: 0, inProgress: 0 },
      tokens: { input: 1, output: 1, reasoning: null, total: 2, estimated: null, rowsWithReportedUsage: 1, rowsEstimatedOnly: 0 },
    },
    activeUsers: 7,
    latencyMs: { avg: null, p95: null },
    byModel: [],
  })
})

afterEach(() => {
  vi.clearAllMocks()
  vi.useRealTimers()
})

const sidebar = () => screen.getByRole('navigation', { name: 'Main' })

describe('navigation and route guards', () => {
  it('shows administration links only for permissions the user holds', () => {
    renderAt('/', ['knowledge.read'])
    expect(within(sidebar()).queryByText('Administration')).not.toBeInTheDocument()
    expect(within(sidebar()).queryByRole('link', { name: 'Users' })).not.toBeInTheDocument()
    expect(within(sidebar()).getByRole('link', { name: 'My usage' })).toBeInTheDocument()
  })

  it('shows Users and Roles to an administrator, and Usage only with usage.read', () => {
    renderAt('/', ADMIN_PERMS)
    expect(within(sidebar()).getByRole('link', { name: 'Users' })).toHaveAttribute('href', '/admin/users')
    expect(within(sidebar()).getByRole('link', { name: 'Roles' })).toHaveAttribute('href', '/admin/roles')
    expect(within(sidebar()).queryByRole('link', { name: 'Usage' })).not.toBeInTheDocument()
  })

  it('keeps the Account navigation with the profile link and sign out', () => {
    renderAt('/', ['knowledge.read'])
    const account = screen.getByRole('navigation', { name: 'Account' })
    expect(within(account).getByRole('link', { name: 'Ada' })).toHaveAttribute('href', '/profile')
    expect(within(account).getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
  })

  it('denies a typed-in admin URL without calling the API', () => {
    renderAt('/admin/users', ['knowledge.read'])
    expect(screen.getByRole('heading', { name: 'Access denied' })).toBeInTheDocument()
    expect(usersApi.listUsers).not.toHaveBeenCalled()
  })

  it('opens and closes the mobile navigation drawer', async () => {
    renderAt('/', ADMIN_PERMS)
    await userEvent.click(screen.getByRole('button', { name: 'Open navigation' }))
    const drawer = screen.getByRole('dialog', { name: 'Navigation' })
    expect(within(drawer).getByRole('link', { name: 'Users' })).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Navigation' })).not.toBeInTheDocument()
  })

  it('shows breadcrumbs from the route', async () => {
    renderAt('/admin/users/new', ADMIN_PERMS)
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' })
    expect(within(crumbs).getByRole('link', { name: 'Users' })).toHaveAttribute('href', '/admin/users')
    expect(within(crumbs).getByText('New user')).toHaveAttribute('aria-current', 'page')
  })
})

describe('overview', () => {
  it('shows backend counts, and usage figures only with usage.read', async () => {
    m(usersApi.listUsers).mockImplementation(async (query) =>
      query.isActive === true ? page([], 9) : query.isActive === false ? page([], 3) : page([user()], 12),
    )
    renderAt('/admin', ADMIN_PERMS)
    expect(await screen.findByText('12')).toBeInTheDocument()
    expect(screen.getByText('9')).toBeInTheDocument()
    expect(screen.getAllByText('3').length).toBeGreaterThan(0)
    expect(screen.getByText('Not available yet')).toBeInTheDocument()
    expect(usageApi.getAdminSummary).not.toHaveBeenCalled()
    expect(await screen.findByRole('link', { name: 'Grace Hopper' })).toBeInTheDocument()
  })

  it('adds assistant usage for usage.read', async () => {
    renderAt('/admin', OWNER_PERMS, ['owner'])
    expect(await screen.findByText('42')).toBeInTheDocument()
    expect(screen.getByText('7')).toBeInTheDocument()
  })
})

describe('user list', () => {
  it('lists users with roles, status and a link to details', async () => {
    renderAt('/admin/users', ADMIN_PERMS)
    const link = await screen.findByRole('link', { name: 'Grace Hopper' })
    expect(link).toHaveAttribute('href', '/admin/users/u-2')
    const row = link.closest('tr')!
    expect(within(row).getByText('Member')).toBeInTheDocument()
    expect(within(row).getAllByText('Active').length).toBeGreaterThan(0)
    expect(within(row).getByText('Never')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'New user' })).toBeInTheDocument()
  })

  it('hides New user without users.create', async () => {
    renderAt('/admin/users', ['users.read'])
    await screen.findByRole('link', { name: 'Grace Hopper' })
    expect(screen.queryByRole('link', { name: 'New user' })).not.toBeInTheDocument()
  })

  it('searches on the server after typing stops, and filters by status', async () => {
    const router = renderAt('/admin/users', ADMIN_PERMS)
    await screen.findByRole('link', { name: 'Grace Hopper' })
    await userEvent.type(screen.getByLabelText('Search'), 'grace')
    await waitFor(() => expect(router.state.location.search).toBe('?q=grace'), { timeout: 3000 })
    await waitFor(() =>
      expect(usersApi.listUsers).toHaveBeenLastCalledWith({ page: 1, pageSize: 20, search: 'grace', isActive: undefined }, expect.anything()),
    )
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'inactive')
    await waitFor(
      () => expect(usersApi.listUsers).toHaveBeenLastCalledWith({ page: 1, pageSize: 20, search: 'grace', isActive: false }, expect.anything()),
      { timeout: 3000 },
    )
  })

  it('pages through results', async () => {
    m(usersApi.listUsers).mockImplementation(async (query) => page([user({ id: `p${query.page}` })], 45, query.page))
    renderAt('/admin/users', ADMIN_PERMS)
    expect(await screen.findByText('Showing 1–20 of 45')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByText('Showing 21–40 of 45')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Previous' })).toBeEnabled()
  })

  it('shows an empty state and a frontend error message', async () => {
    m(usersApi.listUsers).mockResolvedValueOnce(page([], 0))
    renderAt('/admin/users', ADMIN_PERMS)
    expect(await screen.findByText('No users yet')).toBeInTheDocument()
  })

  it('never shows backend error text', async () => {
    m(usersApi.listUsers).mockRejectedValue(httpError(500))
    renderAt('/admin/users', ADMIN_PERMS)
    expect(await screen.findByRole('alert')).toHaveTextContent('temporarily unavailable')
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument()
  })
})

describe('create user', () => {
  it('validates locally without calling the API', async () => {
    renderAt('/admin/users/new', ADMIN_PERMS)
    await screen.findByRole('group', { name: 'Roles' })
    await userEvent.type(screen.getByLabelText('Password'), 'one-passphrase')
    await userEvent.type(screen.getByLabelText('Confirm password'), 'another')
    await userEvent.click(screen.getByRole('button', { name: 'Create user' }))
    expect(screen.getByText('Enter a first name.')).toBeInTheDocument()
    expect(screen.getByText('The passwords do not match.')).toBeInTheDocument()
    expect(usersApi.createUser).not.toHaveBeenCalled()
  })

  it('offers only roles the actor can grant, defaults to member, and creates the user', async () => {
    m(usersApi.createUser).mockResolvedValue(user({ id: 'new-1' }))
    const router = renderAt('/admin/users/new', ADMIN_PERMS)
    const roles = await screen.findByRole('group', { name: 'Roles' })
    expect(within(roles).getByLabelText('Member')).toBeChecked()
    expect(within(roles).getByLabelText('Super Admin')).toBeDisabled()
    expect(within(roles).getByLabelText('Owner')).toBeDisabled()
    await userEvent.click(within(roles).getByLabelText('Reviewer'))

    await userEvent.type(screen.getByLabelText('First name'), 'Grace')
    await userEvent.type(screen.getByLabelText('Last name'), 'Hopper')
    await userEvent.type(screen.getByLabelText('Email'), 'grace@example.com')
    await userEvent.type(screen.getByLabelText('Password'), 'a-long-passphrase-2026')
    await userEvent.type(screen.getByLabelText('Confirm password'), 'a-long-passphrase-2026')
    await userEvent.click(screen.getByRole('button', { name: 'Create user' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/admin/users/new-1'))
    expect(usersApi.createUser).toHaveBeenCalledWith({
      email: 'grace@example.com',
      password: 'a-long-passphrase-2026',
      firstName: 'Grace',
      lastName: 'Hopper',
      roles: ['member', 'reviewer'],
      isVerified: false,
    })
    expect(await screen.findByText('User created.')).toBeInTheDocument()
  })

  it('maps a 409 and a password 422 to frontend wording', async () => {
    renderAt('/admin/users/new', ADMIN_PERMS)
    await screen.findByRole('group', { name: 'Roles' })
    await userEvent.type(screen.getByLabelText('First name'), 'G')
    await userEvent.type(screen.getByLabelText('Last name'), 'H')
    await userEvent.type(screen.getByLabelText('Email'), 'g@example.com')
    await userEvent.type(screen.getByLabelText('Password'), 'x')
    await userEvent.type(screen.getByLabelText('Confirm password'), 'x')

    m(usersApi.createUser).mockRejectedValueOnce(httpError(409))
    await userEvent.click(screen.getByRole('button', { name: 'Create user' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('A user with this email already exists.')

    m(usersApi.createUser).mockRejectedValueOnce(httpError(422, [{ field: 'password', message: SECRET }]))
    await userEvent.click(screen.getByRole('button', { name: 'Create user' }))
    expect(await screen.findByText(/doesn't meet the password policy/)).toBeInTheDocument()
    expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument()
  })

  it('re-reads permissions after a 403', async () => {
    m(usersApi.createUser).mockRejectedValueOnce(httpError(403))
    renderAt('/admin/users/new', ADMIN_PERMS)
    await screen.findByRole('group', { name: 'Roles' })
    const fields: [string, string][] = [['First name', 'G'], ['Last name', 'H'], ['Email', 'g@example.com'], ['Password', 'x'], ['Confirm password', 'x']]
    for (const [label, value] of fields) {
      await userEvent.type(screen.getByLabelText(label), value)
    }
    await userEvent.click(screen.getByRole('button', { name: 'Create user' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("You don't have permission")
    expect(session.refreshSession).toHaveBeenCalled()
  })
})

describe('user details', () => {
  it('shows details, including that MFA is not available', async () => {
    renderAt('/admin/users/u-2', ADMIN_PERMS)
    expect(await screen.findByRole('heading', { name: 'Grace Hopper' })).toBeInTheDocument()
    expect(screen.getByText('Not available on this platform yet')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit profile' })).toBeInTheDocument()
  })

  it('saves profile changes without roles', async () => {
    m(usersApi.updateProfile).mockResolvedValue(user({ firstName: 'Amazing' }))
    renderAt('/admin/users/u-2', ADMIN_PERMS)
    await userEvent.click(await screen.findByRole('button', { name: 'Edit profile' }))
    const first = screen.getByLabelText('First name')
    await userEvent.clear(first)
    await userEvent.type(first, 'Amazing')
    await userEvent.click(screen.getByRole('button', { name: 'Save profile' }))
    await waitFor(() => expect(usersApi.updateProfile).toHaveBeenCalledWith('u-2', { firstName: 'Amazing' }))
    expect(usersApi.setUserRoles).not.toHaveBeenCalled()
  })

  it('changes roles after confirmation, sending only roles', async () => {
    m(usersApi.setUserRoles).mockResolvedValue(user({ roles: ['admin'] }))
    renderAt('/admin/users/u-2', ADMIN_PERMS)
    const roles = await screen.findByRole('group', { name: 'Assigned roles' })
    await userEvent.click(within(roles).getByLabelText('Admin'))
    await userEvent.click(within(roles).getByLabelText('Member'))
    await userEvent.click(screen.getByRole('button', { name: 'Save roles' }))
    const dialog = screen.getByRole('alertdialog')
    expect(dialog).toHaveTextContent('Add: Admin')
    expect(dialog).toHaveTextContent('Remove: Member')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Change roles' }))
    await waitFor(() => expect(usersApi.setUserRoles).toHaveBeenCalledWith('u-2', ['admin']))
    expect(usersApi.updateProfile).not.toHaveBeenCalled()
  })

  it('locks roles and status on your own account, but allows editing your profile', async () => {
    m(usersApi.getUser).mockResolvedValue(user({ id: 'user-1', roles: ['admin'] }))
    renderAt('/admin/users/user-1', ADMIN_PERMS)
    await screen.findByRole('button', { name: 'Edit profile' })
    expect(screen.queryByRole('group', { name: 'Assigned roles' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Deactivate user/ })).not.toBeInTheDocument()
    expect(screen.getAllByText('You cannot change your own roles or account status.').length).toBe(2)
  })

  it('locks a user who has permissions the actor does not hold', async () => {
    m(usersApi.getUser).mockResolvedValue(user({ roles: ['owner'] }))
    renderAt('/admin/users/u-2', ADMIN_PERMS)
    await screen.findByRole('heading', { name: 'Grace Hopper' })
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Edit profile' })).not.toBeInTheDocument())
    expect(screen.getAllByText(/permissions you do not hold/).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Deactivate user' })).not.toBeInTheDocument()
  })

  it('deactivates after confirmation and explains the last-super-admin conflict', async () => {
    m(usersApi.setUserStatus).mockRejectedValueOnce(httpError(409)).mockResolvedValueOnce(user({ isActive: false }))
    renderAt('/admin/users/u-2', ADMIN_PERMS)
    await userEvent.click(await screen.findByRole('button', { name: 'Deactivate user' }))
    const dialog = screen.getByRole('alertdialog')
    expect(dialog).toHaveTextContent('signed out everywhere')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('last active super admin')
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }))
    await waitFor(() => expect(usersApi.setUserStatus).toHaveBeenLastCalledWith('u-2', false))
    expect(await screen.findByText('User deactivated.')).toBeInTheDocument()
  })

  it('shows a not-found message for an unknown user', async () => {
    m(usersApi.getUser).mockRejectedValue(httpError(404))
    renderAt('/admin/users/missing', ADMIN_PERMS)
    expect(await screen.findByRole('alert')).toHaveTextContent('This user was not found.')
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  })
})

describe('roles', () => {
  it('lists roles marked as system or custom', async () => {
    renderAt('/admin/roles', ADMIN_PERMS)
    expect(await screen.findByRole('link', { name: 'Super Admin' })).toHaveAttribute('href', '/admin/roles/super_admin')
    const reviewer = screen.getByRole('link', { name: 'Reviewer' }).closest('li')!
    expect(within(reviewer).getByText('Custom')).toBeInTheDocument()
    expect(within(reviewer).getByText('1 permission')).toBeInTheDocument()
  })

  it('is read-only without roles.manage', async () => {
    renderAt('/admin/roles/member', ADMIN_PERMS)
    const box = await screen.findByLabelText('knowledge.read')
    expect(box).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Save permissions' })).not.toBeInTheDocument()
  })

  it('locks the super admin role and roles the actor holds', async () => {
    renderAt('/admin/roles/super_admin', OWNER_PERMS, ['owner'])
    expect(await screen.findByText(/permissions are fixed/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save permissions' })).not.toBeInTheDocument()
  })

  it('groups permissions by module, disables ones the actor lacks, and saves the full list', async () => {
    m(rolesApi.setRolePermissions).mockResolvedValue(MEMBER_ROLE)
    renderAt('/admin/roles/member', OWNER_PERMS, ['owner'])
    const users = await screen.findByRole('group', { name: 'Users' })
    expect(within(users).getByLabelText('users.read')).toBeEnabled()
    expect(screen.getByLabelText('system.manage')).toBeDisabled()

    await userEvent.click(within(users).getByLabelText('users.read'))
    await userEvent.click(screen.getByRole('button', { name: 'Save permissions' }))
    const dialog = screen.getByRole('alertdialog')
    expect(dialog).toHaveTextContent('Grant: users.read')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Change permissions' }))
    await waitFor(() =>
      expect(rolesApi.setRolePermissions).toHaveBeenCalledWith('member', ['conversations.use', 'knowledge.read', 'users.read']),
    )
    expect(await screen.findByText('Permissions updated.')).toBeInTheDocument()
  })

  it('re-reads permissions after the backend refuses a change', async () => {
    m(rolesApi.setRolePermissions).mockRejectedValue(httpError(403))
    renderAt('/admin/roles/member', OWNER_PERMS, ['owner'])
    await userEvent.click(await screen.findByLabelText('users.read'))
    await userEvent.click(screen.getByRole('button', { name: 'Save permissions' }))
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Change permissions' }))
    expect(await within(screen.getByRole('alertdialog')).findByRole('alert')).toHaveTextContent("You don't have permission")
    expect(session.refreshSession).toHaveBeenCalled()
  })
})

