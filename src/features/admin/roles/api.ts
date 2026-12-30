/** Roles (`/api/v1/roles`): list (roles.read) and replace a role's permissions (roles.manage). */
import { apiClient } from '@/services/api-client'
import type { Role } from '../types'

interface RoleWire {
  name: string
  description: string
  is_system: boolean
  permissions: string[]
}

const toRole = (wire: RoleWire): Role => ({
  name: wire.name,
  description: wire.description,
  isSystem: wire.is_system,
  permissions: wire.permissions,
})

export async function listRoles(signal?: AbortSignal): Promise<Role[]> {
  const { data } = await apiClient.get<RoleWire[]>('/roles', { signal })
  return data.map(toRole)
}

/** Replaces the role's whole permission list with `permissions`. */
export async function setRolePermissions(name: string, permissions: string[]): Promise<Role> {
  const { data } = await apiClient.put<RoleWire>(`/roles/${encodeURIComponent(name)}/permissions`, { permissions })
  return toRole(data)
}
