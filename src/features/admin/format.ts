import type { AdminUser } from './types'

/** "super_admin" -> "Super Admin". Display only: code always uses the role name itself. */
export function roleLabel(name: string): string {
  return name.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

export function fullName(user: Pick<AdminUser, 'firstName' | 'lastName'>): string {
  return `${user.firstName} ${user.lastName}`.trim()
}

/** "users.read" -> module "users". Grouping is by the code's prefix; the backend sends no module names. */
export function permissionModule(code: string): string {
  const dot = code.indexOf('.')
  return dot === -1 ? code : code.slice(0, dot)
}

export function moduleLabel(module: string): string {
  return roleLabel(module)
}
