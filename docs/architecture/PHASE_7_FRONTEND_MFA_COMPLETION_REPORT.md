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
| Manual script: Chrome against the real MFA backend, on a throwaway local database | 27 of 27 checks passed |

The Chrome script is not part of this repository.

## Known limitations

### The Playwright suite has not been run or updated for MFA

`npm run test:e2e` was **not run** in this phase, and no MFA journey was added to it. It cannot pass unchanged against the MFA backend:

- The suite signs in as `super_admin`, `owner` and `admin` with a password only (`signIn`, `signInAndCaptureToken` and `apiLogin` in `e2e/fixtures.ts`). Those roles now get a set-up challenge instead of a session.
- The backend harness it starts, `scripts/e2e_server.py`, is not on `feature/admin-mfa`; it exists only on the backend branch `test/auth-frontend-integration`. It also sets no `MFA_ENCRYPTION_KEY`, without which the backend answers 503 `mfa_unavailable` to accounts that need MFA.
- `ROLE_PERMISSIONS` in `e2e/fixtures.ts` predates `users.mfa_reset` and other newer permissions.

**Before relying on this suite:** bring the harness onto the MFA backend with a test-only key generated for each run, teach the fixtures to enroll and answer with a code, update the expected permissions, and add the MFA journeys.

### Other limitations

- Changing the authenticator app, turning MFA off and the rate-limit message are covered by automated tests with a simulated network, not in Chrome.
- If the user leaves the recovery-code screen early, those codes cannot be shown again. New ones are available from the profile page.
- After an administrative reset, the password alone is enough until that user sets MFA up again. The confirmation dialog says so.
- The main bundle grew from 484 KB to 512 KB, just over Vite's 500 KB warning level.

## Before release

The backend needs migration `0016` and its own `MFA_ENCRYPTION_KEY`. Release this frontend before, or together with, the MFA backend: the previous frontend cannot complete an MFA sign-in.
