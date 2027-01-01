/**
 * Multi-factor authentication. Two groups of calls:
 *
 * - Sign-in steps, authorised by the challenge token in the body (`auth-session.ts` client: no
 *   bearer token, no refresh-and-retry).
 * - Changes to your own set-up, made from a signed-in session through the normal API client.
 *
 * Secrets, recovery codes and challenge tokens stay in component memory: never stored or logged.
 */
import { apiClient } from '@/services/api-client'
import {
  announceSignIn,
  confirmMfaEnrollmentChallengeRequest,
  type MfaEnrollmentResponse,
  startMfaEnrollmentChallengeRequest,
  verifyMfaChallengeRequest,
} from '@/services/auth-session'

export type MfaMethod = 'code' | 'recovery_code'

export interface MfaEnrollment {
  /** Base32 key for typing into an authenticator app by hand. */
  secret: string
  /** Shown as a QR code drawn in the browser; never sent anywhere. */
  otpauthUri: string
}

export interface MfaStatus {
  enabled: boolean
  /** One of the user's roles requires MFA, so it cannot be turned off. */
  required: boolean
  recoveryCodesRemaining: number
}

const toEnrollment = (wire: MfaEnrollmentResponse): MfaEnrollment => ({
  secret: wire.secret,
  otpauthUri: wire.otpauth_uri,
})

/** Pass the second sign-in step. On success the app is told and the user is signed in. */
export async function verifyChallenge(challengeToken: string, method: MfaMethod, value: string): Promise<void> {
  const answer = method === 'code' ? { code: value } : { recovery_code: value }
  announceSignIn(await verifyMfaChallengeRequest(challengeToken, answer))
}

export async function startChallengeEnrollment(challengeToken: string): Promise<MfaEnrollment> {
  return toEnrollment(await startMfaEnrollmentChallengeRequest(challengeToken))
}

/**
 * Confirm the first code. The backend has now created the session, but the recovery codes must be
 * seen first: call `finish` once the user has saved them, and only then does the app open.
 */
export async function confirmChallengeEnrollment(
  challengeToken: string,
  code: string,
): Promise<{ recoveryCodes: string[]; finish: () => void }> {
  const { session, recoveryCodes } = await confirmMfaEnrollmentChallengeRequest(challengeToken, code)
  return { recoveryCodes, finish: () => announceSignIn(session) }
}

/** Your own MFA state. A 404 means this backend has no multi-factor authentication. */
export async function getMfaStatus(signal?: AbortSignal): Promise<MfaStatus> {
  const { data } = await apiClient.get<{ enabled: boolean; required: boolean; recovery_codes_remaining: number }>(
    '/auth/mfa',
    { signal },
  )
  return { enabled: data.enabled, required: data.required, recoveryCodesRemaining: data.recovery_codes_remaining }
}

/** Start (or, with a current code, replace) your set-up. Each call discards the previous new key. */
export async function startEnrollment(password: string, currentCode?: string): Promise<MfaEnrollment> {
  const { data } = await apiClient.post<MfaEnrollmentResponse>('/auth/mfa/enrollment', {
    password,
    ...(currentCode ? { code: currentCode } : {}),
  })
  return toEnrollment(data)
}

/** Returns the new recovery codes. Your other sessions are signed out; this one continues. */
export async function confirmEnrollment(code: string): Promise<string[]> {
  const { data } = await apiClient.post<{ recovery_codes: string[] }>('/auth/mfa/enrollment/confirm', { code })
  return data.recovery_codes
}

/** Replace every recovery code; the old ones stop working. */
export async function regenerateRecoveryCodes(code: string): Promise<string[]> {
  const { data } = await apiClient.post<{ recovery_codes: string[] }>('/auth/mfa/recovery-codes', { code })
  return data.recovery_codes
}

export async function disableMfa(password: string, code: string): Promise<void> {
  await apiClient.post('/auth/mfa/disable', { password, code })
}
