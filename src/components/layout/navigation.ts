import type { Crumb } from '@/components/ui/Breadcrumbs'

export interface NavItem {
  to: string
  label: string
  /** Shown only if the user holds every one of these (UX only: the backend checks each request). */
  permissions?: string[]
  /** Active only on an exact path match (for parents such as "/" and "/admin"). */
  end?: boolean
}

export interface NavSection {
  label: string
  items: NavItem[]
}

/** The sidebar. Permission codes come from the backend; roles are never named here. */
export const NAV_SECTIONS: NavSection[] = [
  {
    label: 'Workspace',
    items: [
      { to: '/', label: 'Home', end: true },
      { to: '/conversations', label: 'Conversations', permissions: ['conversations.use'] },
      { to: '/usage', label: 'My usage' },
    ],
  },
  {
    label: 'Administration',
    items: [
      { to: '/admin', label: 'Overview', permissions: ['users.read'], end: true },
      { to: '/admin/users', label: 'Users', permissions: ['users.read'] },
      { to: '/admin/roles', label: 'Roles', permissions: ['roles.read'] },
      { to: '/admin/usage', label: 'Usage', permissions: ['usage.read'] },
    ],
  },
]

/** The sections and items the user may see; sections left empty are dropped. */
export function visibleSections(hasPermission: (...codes: string[]) => boolean): NavSection[] {
  return NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((item) => !item.permissions || hasPermission(...item.permissions)),
  })).filter((section) => section.items.length > 0)
}

export const ADMIN_CRUMB: Crumb = { label: 'Administration', to: '/admin' }
export const USERS_CRUMB: Crumb = { label: 'Users', to: '/admin/users' }
export const ROLES_CRUMB: Crumb = { label: 'Roles', to: '/admin/roles' }
