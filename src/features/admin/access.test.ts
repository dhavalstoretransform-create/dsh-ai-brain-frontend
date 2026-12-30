import { describe, expect, it } from 'vitest'
import { canGrantRole, canManageUser, diffPermissions, permissionsOf, roleLock } from './access'
import type { Role } from './types'

const role = (name: string, permissions: string[], isSystem = true): Role => ({ name, description: '', isSystem, permissions })
const SUPER = role('super_admin', ['users.read', 'users.update', 'roles.manage', 'system.manage'])
const ADMIN = role('admin', ['users.read', 'users.update'])
const MEMBER = role('member', ['knowledge.read'])
const ROLES = [SUPER, ADMIN, MEMBER]

describe('admin access helpers (UX mirror of the backend rules)', () => {
  it('collects the permissions a user gets from their roles, or null for an unknown role', () => {
    expect(permissionsOf(['admin', 'member'], ROLES)).toEqual(new Set(['users.read', 'users.update', 'knowledge.read']))
    expect(permissionsOf(['ghost'], ROLES)).toBeNull()
  })

  it('allows granting a role only when the actor holds all its permissions', () => {
    const actor = ['users.read', 'users.update', 'knowledge.read']
    expect(canGrantRole(actor, ADMIN)).toBe(true)
    expect(canGrantRole(actor, SUPER)).toBe(false)
  })

  it('allows managing a user only when the actor holds all of their permissions; unknown is left to the backend', () => {
    expect(canManageUser(['users.read'], new Set(['users.read']))).toBe(true)
    expect(canManageUser(['users.read'], new Set(['users.read', 'system.manage']))).toBe(false)
    expect(canManageUser([], null)).toBe(true)
  })

  it('locks the super admin role and roles the actor holds', () => {
    expect(roleLock(SUPER, ['owner'])).toBe('super_admin')
    expect(roleLock(ADMIN, ['admin'])).toBe('held')
    expect(roleLock(MEMBER, ['admin'])).toBeNull()
  })

  it('diffs two lists into sorted additions and removals', () => {
    expect(diffPermissions(['b', 'a'], ['a', 'd', 'c'])).toEqual({ added: ['c', 'd'], removed: ['b'] })
  })
})
