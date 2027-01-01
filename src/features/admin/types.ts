/** A user account as the administration API returns it (`/api/v1/users`). No secrets are ever included. */
export interface AdminUser {
  id: string
  email: string
  firstName: string
  lastName: string
  isActive: boolean
  isVerified: boolean
  roles: string[]
  lastLoginAt: string | null
  createdAt: string
  updatedAt: string
  /** Undefined when the backend has no multi-factor authentication. */
  mfaEnabled?: boolean
}

export interface UserPage {
  items: AdminUser[]
  total: number
  page: number
  pageSize: number
}

export interface UserQuery {
  page: number
  pageSize: number
  /** Matches email, first name or last name (server side). */
  search?: string
  isActive?: boolean
}

export interface NewUser {
  email: string
  password: string
  firstName: string
  lastName: string
  /** Omitted: the backend gives the default role. */
  roles?: string[]
  isVerified: boolean
}

export interface ProfileChanges {
  email?: string
  firstName?: string
  lastName?: string
  isVerified?: boolean
}

/** A role as `/api/v1/roles` returns it. Roles and their permissions are data in the backend. */
export interface Role {
  name: string
  description: string
  /** Seeded by the platform (cannot be renamed or deleted); otherwise a custom role. */
  isSystem: boolean
  permissions: string[]
}
