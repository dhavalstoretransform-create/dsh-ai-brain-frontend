import { ApiError } from '@/services/api-error'
import { refreshSession } from '@/services/auth-session'

export type AdminAction =
  | 'load-users'
  | 'load-user'
  | 'load-roles'
  | 'load-role'
  | 'create-user'
  | 'save-profile'
  | 'save-roles'
  | 'set-status'
  | 'save-permissions'
  | 'reset-mfa'

/** Frontend wording for a failed administration request. Backend text is never shown. */
export function describeAdminError(error: unknown, action: AdminAction): string {
  if (!(error instanceof ApiError)) return 'Something went wrong. Please try again.'
  if (error.kind === 'network' || error.kind === 'timeout') return error.message
  switch (error.status) {
    case 401:
      return 'Your session has ended. Please sign in again.'
    case 403:
      return action.startsWith('load')
        ? "You don't have access to this."
        : "You don't have permission to make this change. Your access may have changed; the page now shows what you can do."
    case 404:
      return action === 'load-role' || action === 'save-permissions' ? 'This role was not found.' : 'This user was not found.'
    case 409:
      if (action === 'create-user' || action === 'save-profile') return 'A user with this email already exists.'
      if (action === 'save-roles' || action === 'set-status') {
        return 'This is the last active super admin. They must stay active and keep the super admin role.'
      }
      return 'This change conflicts with the current data. Reload and try again.'
    case 422:
      return 'Some details are not valid. Check the highlighted fields.'
    case 429:
      return 'Too many requests. Please wait a moment and try again.'
  }
  if (error.status !== undefined && error.status >= 500) return 'The server is temporarily unavailable. Please try again.'
  return 'Something went wrong. Please try again.'
}

export type UserField = 'email' | 'password' | 'firstName' | 'lastName' | 'roles'

const FIELD_NAMES: Record<string, UserField> = {
  email: 'email',
  password: 'password',
  first_name: 'firstName',
  last_name: 'lastName',
  roles: 'roles',
}

const FIELD_MESSAGES: Record<UserField, string> = {
  email: 'Enter a valid email address.',
  password:
    "This password doesn't meet the password policy. Use a longer passphrase that isn't a common password and doesn't contain the email name.",
  firstName: 'Enter a first name of 1 to 100 characters.',
  lastName: 'Enter a last name of 1 to 100 characters.',
  roles: 'Choose between 1 and 10 valid roles.',
}

/**
 * Field messages for a 422. The backend's `details` name the field (`body.email`, `password`); its
 * message text is not shown, only the frontend's own wording for that field.
 */
export function fieldErrors(error: unknown): Partial<Record<UserField, string>> {
  if (!(error instanceof ApiError) || error.status !== 422) return {}
  const result: Partial<Record<UserField, string>> = {}
  for (const { field } of error.fieldErrors) {
    const key = FIELD_NAMES[field.split('.').pop() ?? '']
    if (key) result[key] = FIELD_MESSAGES[key]
  }
  return result
}

/**
 * After a 403 on a change, re-read the signed-in user's permissions (a refresh returns them), so the
 * navigation and controls stop offering what the backend now refuses. A failed refresh signs out.
 */
export function resyncAfterForbidden(error: unknown): void {
  // `mfa_required` has already ended the session (see api-client); a refresh could not help.
  if (error instanceof ApiError && error.status === 403 && error.code !== 'mfa_required') void refreshSession().catch(() => undefined)
}
