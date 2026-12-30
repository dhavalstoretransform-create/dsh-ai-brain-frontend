# Admin frontend: production verification and integration report

- Frontend commit: `76d2c19` (main), deployment `dpl_BWvN1Fr5ju8atmH3bMA4oHAEngH5`
- Backend code checked: `main` at `6515c1e`
- Date: 2026-12-30
- Method: public HTTP checks of both production addresses; headless Chrome on the production site; the frontend driven against the exact backend `main` code on a throwaway local database (created and dropped for this report). No Vercel dashboard or CLI access was available. Nothing in production was changed, and no production data was read or written.

## Summary

The admin frontend deployed, but **production does not work end to end. The cause is not the admin code.** Three blockers from the 29 Dec readiness audit are still open, and a fourth applies to the production hosts as they are now:

| # | Blocker | Where it must be fixed | Evidence |
|---|---|---|---|
| B1 | The production frontend is a blank page. The build has no `VITE_API_BASE_URL` | Vercel env var on the frontend project, then redeploy | Bundle variables; headless Chrome |
| B2 | The production backend answers `500 FUNCTION_INVOCATION_FAILED` on every path | Backend Vercel project; the cause needs the function logs | `curl` of `/`, `/api/v1/health` and `/docs` |
| B3 | Deep links (`/login`, `/admin`, `/admin/users`) return 404 | Frontend `vercel.json` (SPA rewrite) | `curl` |
| B4 | The refresh cookie can never reach the backend from the frontend: `*.vercel.app` subdomains are different sites, and the cookie is `SameSite=strict` | A custom domain, or a same-origin proxy (see below) | Backend `main` config; `vercel.app` is on the Public Suffix List |

**The admin screens themselves are compatible with backend `main`.** All 46 browser and API checks passed against it, covering every endpoint and query parameter the frontend uses.

## 1. Vercel deployment

| Check | Result | Status |
|---|---|---|
| Deployment for `76d2c19` | GitHub commit status "Vercel: Deployment has completed" (2026-12-30 11:40 UTC) | VERIFIED |
| Branch | `VITE_VERCEL_GIT_COMMIT_REF = main`, `VITE_VERCEL_GIT_COMMIT_SHA = 76d2c19…`, `VITE_VERCEL_ENV = production` (from the live bundle) | VERIFIED |
| Build | Completed. The live bundle contains the new admin code | VERIFIED |
| Frontend env vars | **`VITE_API_BASE_URL` is missing**; only Vercel's system variables are present | VERIFIED |
| App loads | **No.** Page error `Missing required environment variable VITE_API_BASE_URL`; `#root` is empty; no request leaves the frontend host | VERIFIED |
| Production URL | `https://dsh-ai-brain-frontend.vercel.app` (`/` answers 200; every other path 404) | VERIFIED |

## 2. Production frontend testing

Not possible. The page doesn't render (B1), and the backend it would call is down (B2). No production screen was verified, and no production account was used.

## 3. API compatibility (frontend vs backend `main`)

The production backend can't be called, so compatibility was checked against the code it would run.

Backend `main` was exported with `git archive` (no `.env`). It was then run on a throwaway local database migrated to head (`0014`), with Qdrant and the LLM disabled. The production build of the frontend, pointed at it, was driven in Chrome as a member, an admin and an owner.

The user, auth, CSRF and error-handling code on `main` is identical to the commit the admin screens were first tested against.

| Frontend call | Backend `main` | Result |
|---|---|---|
| `GET /users?page&page_size&search&is_active` | Same names; `page_size ≤ 100`; `search` 1–100 characters; response `{items, total, page, page_size}` | Compatible, verified live |
| Overview totals (`GET /users?page_size=1[&is_active=…]` → `total`) | As above | Compatible, verified live |
| `GET /users/{id}`, `POST /users`, `PATCH /users/{id}` (profile and roles separately), `PATCH /users/{id}/status` | Unchanged | Compatible, verified live |
| `GET /roles`, `PUT /roles/{name}/permissions` | Unchanged | Compatible, verified live |
| `GET /admin/usage/summary?purpose=all&start_date&end_date` | `PurposeFilter.ALL = "all"`; returns `active_users` and `totals` | Compatible, verified live (owner) |
| Auth (`/auth/login`, `/refresh`, `/logout`, `/me`) | Unchanged; needs `X-CSRF-Protection: 1` and an allowed `Origin` | Compatible **locally**. In production, see B4 and the `CORS_ORIGINS` note below |

**No frontend API change is needed.**

## 4. ADMIN_BACKEND_GAPS.md review

None of the gaps is closed on backend `main` (checked for MFA code, a website entity, role routes other than list and replace-permissions, audit read routes, a permissions route, and user sort or role filters). Production supports none of them, and is currently down regardless.

| Gap | Backend supports? | API change needed? | Frontend-only fix enough? | Security note | Priority |
|---|---|---|---|---|---|
| G1 MFA | No | Yes (new flow) | No | Admin accounts have password-only login | High, after production is up |
| G5 Audit read API | No (writes only) | Yes | No | Needs its own permission and redaction | High |
| G8 No concurrency check on role edits | No | Yes (ETag or version) | No | Silent loss of a permission change | Medium |
| G4 Users per role | No | Yes (`role` filter, `user_count`) | No; client-side filtering would be wrong | None | Medium |
| G6 Permission catalogue | No | Yes (`GET /permissions`) | No | None | Medium |
| G3 Role lifecycle | No | Yes | No | Must keep grant-only-what-you-hold | Medium |
| G7 Sort and stats | No | Optional | Current workaround (3 count calls) is correct | None | Low |
| G2 Websites | No such concept | Product decision first | No | Website isolation cannot be verified: nothing to isolate | Decision |

## 5. Fixes

### Frontend: proposed, not made (each changes production behaviour)

1. **SPA rewrite (B3).** Add a `vercel.json` that serves `index.html` for every non-file path.
2. **Same-origin API proxy (option for B4).** In the same `vercel.json`, rewrite `/api/v1/:path*` to the backend's address, and set `VITE_API_BASE_URL` to the frontend's own origin. Requests then become same-origin, so the `SameSite=strict` refresh cookie works without a custom domain. The alternative is the planned custom domain (`app.<domain>` and `api.<domain>`).

### Configuration: needs your approval and Vercel access

3. **B1.** Set `VITE_API_BASE_URL` (Production scope) on the frontend project and redeploy. With option 2 its value is the frontend origin; otherwise the backend origin.
4. **B2.** Read the backend function logs. Possible causes (UNVERIFIED):
   - **Missing settings.** A clean import of backend `main` with an empty environment fails until `DATABASE_URL`, `SECRET_KEY` and `QDRANT_URL` are set (or `QDRANT_ENABLED=false`). With those five values (including `APP_ENV` and `CORS_ORIGINS`), it imports.
   - **Python version.** `.python-version` pins **3.15**; whether Vercel's Python runtime accepts it is UNKNOWN.
5. **Backend `CORS_ORIGINS`** must include the production frontend origin. CSRF checks `Origin` against the same list, so login fails without it. Not needed with the proxy option, since requests are then same-origin.

### Backend changes

None is needed for the current screens. G1, G3–G6 and G8 need backend work, with a plan and approval first.

## 6. Security verification (against backend `main`, locally)

| Check | Result |
|---|---|
| Protected admin routes | A member typing `/admin/users` sees "Access denied" and no API call is made; after sign-out, admin URLs redirect to login |
| Backend authorization | Member: `GET /users`, `GET /roles`, `POST /users` and `PUT /roles/member/permissions` all 403. Admin: editing an owner, deactivating an owner, changing own roles, deactivating self, creating a super admin, changing role permissions all 403. Owner: granting `system.manage` 403 |
| Role-based access | Navigation and controls match each role; the server allowed exactly the actions the UI offered |
| Website isolation | Not applicable: no website concept exists (G2) |
| Session expiry | With the refresh cookie removed, reload goes to login |
| MFA enforcement | Not applicable: MFA does not exist (G1) |
| Browser logs | No access token, `Bearer` value, JWT or test password in any console message; no page errors |
| Error text | A simulated 500 with backend text shows only the frontend's wording |

## 7. Test results

- Frontend unit tests: 456 passing; typecheck, lint and build clean (at `76d2c19`).
- Live checks against backend `main`: **46 of 46 passed**, 0 page errors.
- Production: frontend deployed but blank; backend 500.

## 8. Files

- Created: this report (uncommitted).
- No application code, configuration or environment variable was changed. The throwaway database and the backend export were removed afterwards.

## 9. Remaining work, in order

1. Read the backend function logs and fix B2.
2. Choose between the same-origin proxy and a custom domain (B4).
3. Approve the frontend `vercel.json` (B3, and B4 if you choose the proxy).
4. Set `VITE_API_BASE_URL` and, if needed, the backend `CORS_ORIGINS`; redeploy both.
5. Re-run the production checks read-only with an existing admin account.
6. Plan backend work for G1, G5, G8, then G4, G6 and G3.

## Update: same-origin proxy and deep links (implemented, not committed)

You approved option 2 (same-origin proxy) and the deep-link fix.

### B2: backend crash, still unconfirmed

There is no Vercel access on this machine (no token, no CLI login, no linked project), so the function logs could not be read. As instructed, the cause was not guessed and the backend was not changed. The two possible causes listed in section 5 remain unverified.

### Changes

| File | Change |
|---|---|
| `vercel.json` (new) | Rewrite 1: `/api/:path*` → `https://dsh-ai-brain-backend.vercel.app/api/:path*` (path unchanged). Rewrite 2: every path except `/api`, `/api/…` and `/assets/…` → `/index.html`. Vercel serves existing files first and applies rewrites in order, so API requests never reach `index.html`, and a missing asset stays a 404 |
| `src/config/env.ts` | `VITE_API_BASE_URL` accepts `/api` (same origin; requests go to `/api/v1`) as well as an `http(s)` origin (unchanged behaviour). Other relative values and non-web schemes are refused, because only `/api` keeps the cookie path `/api/v1/auth` matching |
| `src/services/api-paths.ts` | Uses the resolved URL |
| `src/config/env.test.ts`, `src/config/vercel-routing.server.test.ts` (new) | Parsing rules; rule order; paths that must and must not reach the app |
| `.env.example`, `README.md` | Document `/api` for production |

### Cookies and sessions through the proxy

The backend sets `dsh_refresh` with `HttpOnly; Secure; SameSite=strict; Path=/api/v1/auth` and no `Domain` (`COOKIE_DOMAIN` unset). Through the proxy, the cookie therefore belongs to the frontend's host and is sent only to its `/api/v1/auth/*`. The browser never contacts the backend host, so the cookie is first-party. No cookie attribute was relaxed.

The access token remains in memory only.

### Verification

Method: a local server applies the real `vercel.json` (static files, then the rewrites in order; proxying preserves method, headers, body and query; Host set to the destination; status and `Set-Cookie` returned unchanged). It served a build with `VITE_API_BASE_URL=/api`, in front of backend `main` (`6515c1e`) on a throwaway local database.

- HTTP:
  - deep links `/`, `/login`, `/admin`, `/admin/users`, `/admin/users/new`, `/admin/roles/member`, `/profile` and `/conversations/:id` return the app;
  - `/assets/missing.js` returns 404;
  - `/api` returns the backend's JSON 404;
  - the query string reaches the backend intact;
  - 401 (with `WWW-Authenticate`) and 403 `csrf_rejected` pass through unchanged;
  - a forged `Origin` is refused.
- Browser: **23 of 23** session checks passed:
  - loads, and login works;
  - the cookie is stored on the frontend host and invisible to scripts;
  - full reloads keep the session through the rotating refresh;
  - admin deep links load, including with a query string;
  - only the frontend origin and same-origin `/api/v1` paths are contacted;
  - logout clears the cookie;
  - an expired session redirects to login;
  - a member is refused by the UI and by the API through the proxy (403), and anonymous calls get 401;
  - no tokens or passwords appear in the console, and there are no page errors.
- The full admin check (**46 of 46**) also passed through the proxy.
- Unit tests: **479** passing; typecheck, lint and build clean.

Not verified: Vercel's own rewrite execution. Check it after deploy with the steps below.

### Deployment requirements (configuration, not code)

1. **Fix B2** (backend function logs first).
2. **Frontend project, Production scope:** `VITE_API_BASE_URL=/api`, then redeploy. On a Windows shell, Git Bash rewrites `/api` into a path; set it in the Vercel dashboard instead.
3. **Backend `CORS_ORIGINS`** must contain `https://dsh-ai-brain-frontend.vercel.app`. The CSRF check compares the browser's `Origin`, which the proxy forwards, against this list, so login and refresh fail without it.
4. **Backend `COOKIE_DOMAIN`** must stay unset; a domain value would bind the cookie to the backend host.
5. **Verify after deploy:**
   - `GET /api/v1/health` on the frontend domain;
   - login, reload, logout;
   - **the client IP the backend records.** The backend uses the connection address and deliberately ignores `X-Forwarded-For`. If it sees one proxy address for everyone, the per-IP login failure limit (`LOGIN_MAX_FAILURES_PER_IP`) would count all users together. That would need a backend change, which requires a plan and your approval.
