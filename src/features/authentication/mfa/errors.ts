import { ApiError } from '@/services/api-error'

export type MfaField = 'code' | 'recovery_code' | 'password'

export interface MfaFailure {
  message: string
  /** The input to mark as wrong; otherwise the message is about the whole step. */
  field?: MfaField
  /** The sign-in step is over (expired, used up or unknown challenge): start again with the password. */
  restart?: boolean
}

const FIELD_MESSAGES: Record<MfaField, string> = {
  code: 'That code was not accepted. Enter the newest code from your authenticator app. Each code works only once.',
  recovery_code: 'That recovery code was not accepted. Check it, or use a different one. Each code works only once.',
  password: 'That password is not correct.',
}

function describeWait(seconds: number | undefined): string {
  if (seconds === undefined) return 'a few minutes'
  const minutes = Math.ceil(seconds / 60)
  return minutes <= 1 ? 'a minute' : `${minutes} minutes`
}

function isMfaField(name: string | undefined): name is MfaField {
  return name === 'code' || name === 'recovery_code' || name === 'password'
}

/**
 * Frontend wording for a failed multi-factor request. Backend text is never shown, and nothing says
 * whether a code was wrong, already used, or belongs to an account.
 * `stage` is "sign-in" while only a challenge exists: there a 401 means the challenge is over.
 */
export function describeMfaError(error: unknown, stage: 'sign-in' | 'account'): MfaFailure {
  const fallback = 'Something went wrong. Please try again.'
  if (!(error instanceof ApiError)) return { message: fallback }
  if (error.kind === 'network' || error.kind === 'timeout') return { message: error.message }
  if (error.status === 401) {
    return stage === 'sign-in'
      ? { restart: true, message: 'This sign-in step has expired or was tried too many times. Please sign in again.' }
      : { message: 'Your session has ended. Please sign in again.' }
  }
  if (error.status === 422) {
    const field = error.fieldErrors.map((entry) => entry.field.split('.').pop()).find(isMfaField)
    return field ? { field, message: FIELD_MESSAGES[field] } : { message: 'Check what you entered and try again.' }
  }
  if (error.status === 429) {
    return { message: `Too many attempts. Please wait ${describeWait(error.retryAfterSeconds)} and try again.` }
  }
  if (error.code === 'csrf_rejected') {
    return { message: 'This was blocked by a security check. Reload the page and try again.' }
  }
  if (error.status === 403) return { message: 'This is not allowed for your account.' }
  if (error.code === 'mfa_unavailable') {
    return { message: 'Multi-factor authentication is not available right now. Please try again later.' }
  }
  if (error.status !== undefined && error.status >= 500) {
    return { message: 'The service is temporarily unavailable. Please try again shortly.' }
  }
  return { message: fallback }
}

/** The six digits of an authenticator code, or null. Apps show them as "123 456", so spaces are fine. */
export function parseTotpCode(text: string): string | null {
  const digits = text.replace(/\s/g, '')
  return /^\d{6}$/.test(digits) ? digits : null
}

/** A recovery code in its `xxxxx-xxxxx` form, or null. Case, spaces and the dash do not matter. */
export function parseRecoveryCode(text: string): string | null {
  const letters = text.replace(/[\s-]/g, '').toLowerCase()
  return /^[a-z0-9]{10}$/.test(letters) ? `${letters.slice(0, 5)}-${letters.slice(5)}` : null
}

export const CODE_FORMAT_ERROR = 'Enter the 6-digit code from your authenticator app.'
export const RECOVERY_FORMAT_ERROR = 'Enter a recovery code: two groups of five letters and digits.'
