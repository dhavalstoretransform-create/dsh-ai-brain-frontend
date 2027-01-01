/**
 * User administration (`/api/v1/users`). Every route checks a permission on the server
 * (users.read / users.create / users.update / users.deactivate / users.mfa_reset); the UI only hides what it expects
 * to be refused. Responses stay in memory and are never logged.
 */
import { apiClient } from '@/services/api-client'
import type { AdminUser, NewUser, ProfileChanges, UserPage, UserQuery } from '../types'

export const USERS_PAGE_SIZE = 20

interface UserWire {
  id: string
  email: string
  first_name: string
  last_name: string
  is_active: boolean
  is_verified: boolean
  roles: string[]
  last_login_at: string | null
  created_at: string
  updated_at: string
  mfa_enabled?: boolean
}

export function toAdminUser(wire: UserWire): AdminUser {
  return {
    id: wire.id,
    email: wire.email,
    firstName: wire.first_name,
    lastName: wire.last_name,
    isActive: wire.is_active,
    isVerified: wire.is_verified,
    roles: wire.roles,
    lastLoginAt: wire.last_login_at,
    createdAt: wire.created_at,
    updatedAt: wire.updated_at,
    mfaEnabled: wire.mfa_enabled,
  }
}

const userPath = (id: string) => `/users/${encodeURIComponent(id)}`

export async function listUsers(query: UserQuery, signal?: AbortSignal): Promise<UserPage> {
  const { data } = await apiClient.get<{ items: UserWire[]; total: number; page: number; page_size: number }>('/users', {
    params: {
      page: query.page,
      page_size: query.pageSize,
      ...(query.search ? { search: query.search } : {}),
      ...(query.isActive !== undefined ? { is_active: query.isActive } : {}),
    },
    signal,
  })
  return { items: data.items.map(toAdminUser), total: data.total, page: data.page, pageSize: data.page_size }
}

export async function getUser(id: string, signal?: AbortSignal): Promise<AdminUser> {
  const { data } = await apiClient.get<UserWire>(userPath(id), { signal })
  return toAdminUser(data)
}

export async function createUser(user: NewUser): Promise<AdminUser> {
  const { data } = await apiClient.post<UserWire>('/users', {
    email: user.email,
    password: user.password,
    first_name: user.firstName,
    last_name: user.lastName,
    ...(user.roles ? { roles: user.roles } : {}),
    is_verified: user.isVerified,
  })
  return toAdminUser(data)
}

/**
 * Profile fields only. Roles go through `setUserRoles`: the backend refuses any update of one's own
 * account that includes roles, so they are never sent together with profile changes.
 */
export async function updateProfile(id: string, changes: ProfileChanges): Promise<AdminUser> {
  const { data } = await apiClient.patch<UserWire>(userPath(id), {
    ...(changes.email !== undefined ? { email: changes.email } : {}),
    ...(changes.firstName !== undefined ? { first_name: changes.firstName } : {}),
    ...(changes.lastName !== undefined ? { last_name: changes.lastName } : {}),
    ...(changes.isVerified !== undefined ? { is_verified: changes.isVerified } : {}),
  })
  return toAdminUser(data)
}

export async function setUserRoles(id: string, roles: string[]): Promise<AdminUser> {
  const { data } = await apiClient.patch<UserWire>(userPath(id), { roles })
  return toAdminUser(data)
}

export async function setUserStatus(id: string, isActive: boolean): Promise<AdminUser> {
  const { data } = await apiClient.patch<UserWire>(`${userPath(id)}/status`, { is_active: isActive })
  return toAdminUser(data)
}

/** Remove a user's MFA and sign them out everywhere. Needs an MFA-verified session of your own. */
export async function resetUserMfa(id: string): Promise<void> {
  await apiClient.post(`${userPath(id)}/mfa/reset`)
}
