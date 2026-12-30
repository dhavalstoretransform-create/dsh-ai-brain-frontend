/**
 * The backend's user-management rules, mirrored so the UI can disable what would be refused. These
 * are conveniences only: the backend re-checks every request and is the authority
 * (app/modules/users/service.py: _ensure_can_grant, _ensure_can_manage, set_role_permissions).
 */
import type { Role } from './types'

export const SUPER_ADMIN_ROLE = 'super_admin'

/** The permissions a set of role names grants, or null if any role is unknown (cannot tell). */
export function permissionsOf(roleNames: readonly string[], roles: readonly Role[]): Set<string> | null {
  const byName = new Map(roles.map((role) => [role.name, role]))
  const result = new Set<string>()
  for (const name of roleNames) {
    const role = byName.get(name)
    if (!role) return null
    for (const code of role.permissions) result.add(code)
  }
  return result
}

const holdsAll = (held: readonly string[], wanted: Iterable<string>) => {
  const mine = new Set(held)
  for (const code of wanted) if (!mine.has(code)) return false
  return true
}

/** You may assign a role only if you hold every permission it grants. */
export function canGrantRole(actorPermissions: readonly string[], role: Role): boolean {
  return holdsAll(actorPermissions, role.permissions)
}

/** You may manage a user only if you hold every permission they have. Unknown (null) is left to the backend. */
export function canManageUser(actorPermissions: readonly string[], targetPermissions: Set<string> | null): boolean {
  return targetPermissions === null || holdsAll(actorPermissions, targetPermissions)
}

export type RoleLock = 'super_admin' | 'held' | null

/** Why a role's permissions cannot be edited by this actor, if they cannot. */
export function roleLock(role: Role, actorRoles: readonly string[]): RoleLock {
  if (role.name === SUPER_ADMIN_ROLE) return 'super_admin'
  if (actorRoles.includes(role.name)) return 'held'
  return null
}

/** Permissions added and removed between two lists, sorted. */
export function diffPermissions(before: Iterable<string>, after: Iterable<string>) {
  const was = new Set(before)
  const now = new Set(after)
  return {
    added: [...now].filter((code) => !was.has(code)).sort(),
    removed: [...was].filter((code) => !now.has(code)).sort(),
  }
}
