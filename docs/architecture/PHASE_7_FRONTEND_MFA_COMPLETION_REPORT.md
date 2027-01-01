# Phase 7: frontend multi-factor authentication, completion report

- Date: 2027-01-01
- Frontend: branch `feature/mfa-sign-in`, based on `e8d5556`
- Backend checked: branch `feature/admin-mfa` at `86e847a` (migration `0016`), unchanged by this phase
- Status: not merged or deployed

## What was built

| Area | Behaviour |
|---|---|
| Sign-in | A correct password gives a session, a code step or a set-up step. Any other answer is refused. |
| Code step | Six-digit authenticator code, or a recovery code instead. |
| Set-up step | QR code drawn in the browser, manual key, first code, then recovery codes that must be confirmed as saved before the app opens. |
| Profile page | Set up, change the authenticator app, get new recovery codes, turn off (when no role requires MFA). |
| User details page | MFA status, and "Reset MFA" for holders of `users.mfa_reset`. |

The screens are in `src/features/authentication/mfa/`; the session rules are in `src/services/auth-session.ts`.

## Security rules

- The challenge token stays in the login page's memory. It is never stored, never put in the address or history, never sent as a bearer token, and sent only to `/auth/mfa/challenge*`.
- The access token is set in one place, and only from a complete session. A session that still needs MFA is refused.
- A 403 `mfa_required` on any API or streaming request ends the local session once, without a refresh, and asks the user to sign in again.
- Secrets and recovery codes are not stored or logged. The QR code uses the local package `uqr` 0.1.3 (MIT, no dependencies); no external service is called.
- The backend stays authoritative. Route guards are for the user experience only.

## Test results

| Check | Result |
|---|---|
| `npm test` | 535 passed (479 existing, unmodified; 56 new) |
| `npm run lint`, `npm run typecheck`, `npm run build` | Clean |
| `npm run test:e2e` (Playwright, real MFA backend) | 45 passed, twice in a row (34 existing, adapted; 11 new) |
| Manual script: Chrome against the real MFA backend, on a throwaway local database | 27 of 27 checks passed |

The manual script is not part of this repository. The Playwright suite was updated after the first commit of this phase; see [Authentication integration testing](../integration/AUTHENTICATION_INTEGRATION_TESTING.md).

## Known limitations

- The Playwright suite checks that the QR code is shown but sets up the account with the manual key. Reading the QR code back was done only in the manual Chrome script.
- The Playwright suite needs a backend with both MFA and the test harness. Until they are merged, that is the backend branch `test/e2e-mfa-harness`.
- The expiry of a challenge after its time limit is covered with a simulated network only; the suite covers a challenge that is used up.
- If the user leaves the recovery-code screen early, those codes cannot be shown again. New ones are available from the profile page.
- After an administrative reset, the password alone is enough until that user sets MFA up again. The confirmation dialog says so.
- The main bundle grew from 484 KB to 512 KB, just over Vite's 500 KB warning level.

## Before release

The backend needs migration `0016` and its own `MFA_ENCRYPTION_KEY`. Release this frontend before, or together with, the MFA backend: the previous frontend cannot complete an MFA sign-in.
