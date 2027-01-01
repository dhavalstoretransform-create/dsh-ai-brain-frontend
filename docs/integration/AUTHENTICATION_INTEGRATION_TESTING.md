# Authentication integration testing

How the React frontend and the FastAPI backend authenticate together, how that is tested, and what the tests found.

- Frontend: `dsh-ai-brain-frontend`, based on `df8b0f8`
- Backend: `dsh-ai-brain-backend`, based on `22bf891`
- Verified: 2026-12-21, all suites passing (counts are under [Test commands](#test-commands))
- E2E updated 2027-01-01 for multi-factor authentication: frontend `feature/mfa-sign-in`, backend `test/e2e-mfa-harness` (the harness on top of `feature/admin-mfa`)

## Architecture

| Piece | Where it lives | Lifetime |
|---|---|---|
| Access token (JWT, HS256, `sub` = user id, `sid` = session id) | JavaScript memory only (`src/services/auth-token.ts`) | 15 minutes; lost on reload |
| Refresh token (256-bit random, stored server-side as SHA-256) | `dsh_refresh` cookie: `HttpOnly; Secure; SameSite=Strict; Path=/api/v1/auth` | 7 days, rotated on every refresh, session capped at `SESSION_MAX_LIFETIME_DAYS` |
| Roles and permissions | PostgreSQL, loaded on **every** request | Changes apply on the next request |

Nothing is written to `localStorage` or `sessionStorage`. Page scripts cannot read the refresh cookie, and the browser sends it only to `/api/v1/auth/*`.

The two token types are stored differently on purpose. Stealing the access token through XSS gives at most 15 minutes and stops working at logout. The refresh token cannot be read by any script at all.

### Frontend modules

| Module | Role |
|---|---|
| `services/auth-session.ts` | `authClient` for the cookie endpoints (`withCredentials`, `X-CSRF-Protection: 1`). `refreshSession()` is single-flight within a tab and serialised across tabs with the Web Locks API (`dsh-ai-brain:auth-refresh`). |
| `services/api-client.ts` | `apiClient` for everything else: adds `Authorization: Bearer`. On a `401` it refreshes once (shared) and retries once. It never sends cookies. |
| `features/authentication/AuthProvider.tsx` | Restores the session on load, follows `refreshed` and `expired` events, and provides `signIn` and `signOut`. |
| `features/authentication/components/ProtectedRoute.tsx` | Route guard for the user experience only. |
| `features/authentication/components/UserProfile.tsx` | Loads `GET /auth/me`, with loading, error and retry states. |

## API contract

All paths are under `/api/v1`. Every error has the shape `{"error": {"code", "message", "request_id", "details?"}}`, and `request_id` matches the `X-Request-ID` header.

| Endpoint | Request | Success | Failures |
|---|---|---|---|
| `POST /auth/login` | JSON `{email, password}`; unknown fields rejected; CSRF header plus allowed `Origin` | `200 TokenResponse` + `Set-Cookie`, `Cache-Control: no-store` | `401` generic ("Invalid email or password.") for a wrong password, unknown email **or disabled account**; `422`; `429` + `Retry-After`; `403 csrf_rejected` |
| `POST /auth/refresh` | Cookie + CSRF | `200 TokenResponse` + rotated cookie | `401` and the cookie is cleared; reuse of a rotated token revokes the whole session |
| `POST /auth/logout` | Cookie + CSRF | `204`, even with no session; the cookie is cleared | `403 csrf_rejected` |
| `GET /auth/me` | `Authorization: Bearer` | `200` user, `no-store` | `401` + `WWW-Authenticate: Bearer` |

`TokenResponse` is `{access_token, token_type: "bearer", expires_in, user}`. `user` is `{id, email, first_name, last_name, is_verified, last_login_at, roles, permissions}`.

The backend test `test_login_and_refresh_return_exactly_the_shape_the_frontend_reads` pins these field sets against the frontend's `SessionUser` and `TokenResponse` types. A field added or renamed on either side fails that test.

### Compatibility report

This report was written before any code changes.

| Area | Result |
|---|---|
| Methods, paths, request bodies | Match |
| Response and error shapes | Match exactly |
| Authentication headers, CSRF header, credentials mode | Match; `Accept` is CORS-safelisted |
| Expiry fields | Compatible. The frontend refreshes when it gets a `401`, not ahead of time from `expires_in`. |
| `GET /auth/me` | **Gap**: not called. The profile showed the copy of the user kept since sign-in. **Fixed.** |
| Login error messages | **Issue**: for statuses it did not map, the page displayed the backend's own message. **Fixed.** |

No contract change was needed on either side.

## Authentication flow

1. **Login**: the form validates the input, then `authClient` posts the credentials. The access token goes to memory, the backend sets the cookie, and `AuthProvider` becomes `authenticated`.
2. **Reload**: memory is empty. `AuthProvider` calls `refreshSession()`. The cookie is exchanged for a new access token, and the cookie is rotated.
3. **API call with an expired or invalid access token**: the server answers `401`. `apiClient` runs one shared refresh and retries the request once.
4. **Refresh rejected (`401`)**: the access token is cleared and an `expired` event fires. The user is sent to `/login`, which says "Your session has expired."
5. **Refresh failed on the network**: the session is **not** ended, because a network failure says nothing about whether the session is valid.
6. **Logout**: `POST /auth/logout`. The server revokes the session, and local state is cleared even if the server is unreachable.

### Session lifecycle

- Each login creates a new session (refresh-token family). Login never adopts a cookie the browser already has, so the app is not open to session fixation.
- The refresh cookie persists for 7 days, so a session survives a browser restart.
- The server checks on every request that the token's session is still active and belongs to the token's user. Logout, deactivation, password change and reuse detection therefore end access tokens immediately, including in other tabs.
- Concurrent refreshes: if two requests present the same cookie, the second counts as token reuse and **ends the session**. That is correct server behaviour, so the frontend must never do it. It uses one in-flight refresh per tab plus a Web Lock across tabs. The E2E test for this fails when the lock is removed (checked by temporarily disabling it).

## Profile integration

`UserProfile` calls `GET /auth/me` through `apiClient`, so an expired access token is refreshed transparently. It covers these states:

- **Loading**: "Loading your profile…".
- **Loaded**: the user as the database reports them now, so role changes made after sign-in appear.
- **Missing data**: an empty name falls back to the email address. No roles or permissions shows "None". A null `last_login_at` shows "First sign-in".
- **Error**: a message written by the frontend, with **Try again** and **Sign out**. Backend text is never shown. Network and timeout errors explain the problem.
- **Session expired while viewing**: the user is redirected to `/login` with the expired notice.

The backend has no self-service profile update endpoint. `PATCH /users/{id}` requires `users.update` and is an admin operation. Profile editing is therefore not part of this milestone.

## RBAC

Permission codes are checked on the server (`require_permission`), and the role-to-permission mapping is data in PostgreSQL. The seeded mapping:

| Role | Permissions |
|---|---|
| super_admin | all 14 |
| owner | everything except `system.manage` |
| admin | `users.*` except `users.mfa_reset`, `roles.read`, `knowledge.read`, `knowledge.manage`, `agents.manage`, `conversations.use` |
| member | `knowledge.read`, `conversations.use` |
| coach | `knowledge.read` |

Tested matrix (backend and E2E). Anonymous requests get `401` on every endpoint below.

| Endpoint | super_admin | owner | admin | member | coach |
|---|---|---|---|---|---|
| `GET /auth/me` | 200 | 200 | 200 | 200 | 200 |
| `GET /users` | 200 | 200 | 200 | 403 | 403 |
| `GET /roles` | 200 | 200 | 200 | 403 | 403 |
| `GET /knowledge/sources` | 200 | 200 | 200 | 403 | 403 |
| `POST /users` | 201 | 201 | 201 | 403 | 403 |
| `PUT /roles/coach/permissions` | 200 | 200 | 403 | 403 | 403 |

The frontend's `ProtectedRoute permissions={...}` and `hasPermission()` only hide what a user cannot use. Tests confirm that extra `roles` or `permissions` claims inside a token are ignored, and that a validly signed token whose `sub` points at another user is rejected.

## CORS and environment

| Setting | Development | E2E | Production requirement |
|---|---|---|---|
| Frontend origin | `http://localhost:5173` | `http://localhost:5174` | `https://…` |
| `VITE_API_BASE_URL` | `.env.local` (`http://localhost:8001` on this PC) | `http://localhost:8011` | `https://…`, same site as the frontend |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | the E2E origin only | exact origins, no `*` (enforced) |
| `COOKIE_SECURE` | default `true` | `true` | `true` (enforced in staging and production) |
| `COOKIE_SAMESITE` | `strict` | `strict` | `strict` or `lax` |

Rules:

- **Use `localhost` on both sides, never `127.0.0.1` on just one.** With `SameSite=Strict`, those count as different sites. Login works, but the browser drops the refresh cookie, so every reload signs the user out. `http://127.0.0.1:5173` is in the development `CORS_ORIGINS`, but it only works if the API is opened as `127.0.0.1` too.
- In production the frontend and API must be on the same site (for example `app.example.com` and `api.example.com`). Otherwise a Strict cookie is never sent.
- Browsers accept `Secure` cookies from `http://localhost`, so development does not need `COOKIE_SECURE=false`.
- `VITE_*` values are built into the public bundle. The only one is the API URL; no credentials.
- No `.env` file is committed in either repository.

## Test environment

### Safety

- **Neon is never used.** In development, the backend `.env` sets `DATABASE_URL` to Neon. The backend tests (`tests/conftest.py`) and the E2E server (`scripts/e2e_server.py`) both ignore it. They build a URL that points to `127.0.0.1` and refuse to run unless the database name ends with `_test` (or `_e2e_test` for E2E).
- E2E uses its own database, `dsh_ai_brain_e2e_test`, separate from the pytest database. It is dropped and recreated, migrated and seeded on every run.
- The E2E server generates a random `SECRET_KEY` and `MFA_ENCRYPTION_KEY` for each run.
- `super_admin`, `owner` and `admin` must use MFA. `e2e/global-setup.ts` sets it up for the seeded super admin and passes only its access token to the tests, in the process environment. Each test that signs in as one of these roles creates its own account (`createAccount` in `e2e/fixtures.ts`), so no test shares an authenticator with another. `e2e/totp.ts` plays the authenticator app.
- The seeded accounts (`e2e.<role>@example.com`, plus `e2e.disabled@…` and `e2e.ratelimit@…`) share a test-only password defined in `e2e/fixtures.ts`. They exist only in the throwaway local database. No test depends on a personal account.

### Prerequisites

- The backend repository next to this one (`../DSH-AI-BRAIN-BACKEND`) with its `venv`, or set `E2E_BACKEND_DIR` and `E2E_BACKEND_PYTHON`. The checked-out backend must contain both MFA and `scripts/e2e_server.py`: until they are merged, that is the branch `test/e2e-mfa-harness`.
- A backend folder without its own `.env` (a git worktree, for example) also needs `E2E_DATABASE_URL`, pointing to `127.0.0.1` and a database name that ends with `_e2e_test`. That database is dropped and recreated.
- Local PostgreSQL and Qdrant running: `docker compose up -d` in the backend.
- Google Chrome installed, or set `E2E_BROWSER_CHANNEL` (for example `msedge`).

## Test commands

| Level | Command | Where | Count |
|---|---|---|---|
| 1. Frontend unit (mocked backend) | `npm test` | frontend | 55 tests, 8 files |
| 2. Backend (local `*_test` database) | `REQUIRE_SERVICES=1 pytest tests/integration/test_auth.py tests/integration/test_users_api.py tests/unit/test_security.py tests/integration/test_auth_frontend_contract.py` | backend | 111 tests (72 existing + 39 new) |
| 3. End-to-end (real frontend, real backend) | `npm run test:e2e` | frontend | 45 tests (34 + 11 for MFA) |

`npm run test:e2e` starts both servers itself, on ports 8011 and 5174, so it can run alongside `npm run dev`. It stops them when it finishes. The suite is deterministic: it ran twice in a row with every test passing.

The level 1 and 2 counts are from 2026-12-21. The level 2 contract tests (`test_auth_frontend_contract.py`) are only on the backend branch `test/auth-frontend-integration` and have not been updated for MFA.

### Coverage map

| Area | Unit (frontend) | Backend | E2E |
|---|---|---|---|
| Login: valid, invalid, missing, disabled, malformed, rate limited | ✓ | ✓ | ✓ |
| Backend unavailable, timeout, 5xx without leaking details | ✓ | — | ✓ (unavailable and 5xx simulated in the browser) |
| Refresh, rotation, reuse detection, expiry, revocation | ✓ | ✓ | ✓ |
| Concurrent refresh (same tab, across tabs, same cookie on the server) | ✓ | ✓ | ✓ |
| Session restore: reload, multiple tabs, browser restart, refresh failure, offline | ✓ | — | ✓ |
| Logout, then protected access | ✓ | ✓ | ✓ |
| Profile: data, loading, error, missing data, expiry while viewing | ✓ | ✓ (`/me` shape) | ✓ |
| RBAC: all 5 roles, 401 and 403, escalation, user-id manipulation | ✓ (guard) | ✓ | ✓ |
| MFA: first set-up, code, recovery code, replay, attempt limits, self-service, administrative reset, promotion | ✓ | ✓ | ✓ |
| Cookie attributes, no tokens in storage or logs | ✓ | ✓ | ✓ |
| CORS rejection, CSRF, tampered tokens, session fixation | — | ✓ | ✓ (except fixation) |

## Security findings

| # | Finding | Severity | Status |
|---|---|---|---|
| 1 | The login page displayed backend error text for unmapped statuses (5xx, CSRF). The backend's messages are generic, but the UI should not depend on that. | Low | Fixed: all login messages are written by the frontend |
| 2 | The profile page showed roles from sign-in time, which could be stale for up to a session's lifetime. | Low | Fixed: the profile reads `GET /auth/me` |
| 3 | The backend development `.env` points at Neon. Any tool that reads `.env` unchanged writes to the hosted database. | Medium (process) | Mitigated for tests; see Known limitations |
| 4 | Concurrent refreshes with the same cookie end the session. This is correct server behaviour, and the frontend must serialise refreshes. | Info | Verified: protected by the Web Lock and covered by tests that fail without it |
| 5 | Defense in depth confirmed: `alg=none`, wrong key, altered signature, swapped `sub`, token-embedded roles, cross-origin `fetch`, cross-site forms and a mismatched `Origin` are all rejected. | Info | Verified |

No backend authorization was weakened, and no API contract was changed.

## Known limitations

- **No cross-tab sign-out broadcast.** After signing out in one tab, another tab keeps showing the app until its next API call. That call is refused by the server and the tab is sent to login. A `BroadcastChannel` message would make this immediate.
- **No proactive refresh.** The first request after 15 minutes costs one extra round trip (`401`, refresh, retry). `expires_in` could schedule a refresh slightly before expiry.
- **Access-token expiry in E2E is simulated.** One `/auth/me` request is sent with an unusable token. The backend's `401`, the refresh, the rotation and the retry are all real. Real expiry (`ACCESS_TOKEN_EXPIRE_MINUTES=1`) would add over a minute per run. The backend test `test_expired_access_token_is_rejected` covers a genuinely expired JWT.
- **Some failures are simulated in the browser.** Backend unavailable, 5xx and offline are produced with Playwright routing and offline mode. The 15-second client timeout is covered only by unit tests.
- **Not yet testable end to end.** No route uses a permission-specific `ProtectedRoute` yet; the guard itself is unit-tested. There is also no self-service profile edit or password-change UI.
- **Neon in the development `.env`.** Recommendation: develop against local docker PostgreSQL, and keep Neon credentials out of the default `.env`.
