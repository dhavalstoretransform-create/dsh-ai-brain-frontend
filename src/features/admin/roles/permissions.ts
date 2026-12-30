import { moduleLabel, permissionModule } from '../format'
import type { Role } from '../types'

export interface PermissionGroup {
  module: string
  label: string
  codes: string[]
}

/**
 * Every permission code that appears on any role. The backend has no endpoint listing all
 * permissions, so a code held by no role cannot be shown (documented in ADMIN_BACKEND_GAPS.md).
 */
export function knownPermissions(roles: readonly Role[]): string[] {
  return [...new Set(roles.flatMap((role) => role.permissions))].sort()
}

/** Codes grouped by their prefix ("users.read" -> "users"), groups and codes sorted. */
export function groupByModule(codes: readonly string[]): PermissionGroup[] {
  const groups = new Map<string, string[]>()
  for (const code of codes) {
    const module = permissionModule(code)
    groups.set(module, [...(groups.get(module) ?? []), code])
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([module, list]) => ({ module, label: moduleLabel(module), codes: [...list].sort() }))
}
