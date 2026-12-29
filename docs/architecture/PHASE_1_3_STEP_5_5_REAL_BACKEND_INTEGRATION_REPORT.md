# Phase 1.3 Step 5.5 — Real Backend Integration Report

Date: 2026-12-29. Audit: `PHASE_1_3_STEP_5_5_INTEGRATION_AUDIT.md` (Phase A).
No credentials, tokens or connection strings appear in this report.

## 1. Environment

| Item | Value |
| --- | --- |
| Backend | `phase-1.2-conversation-intelligence` @ `4ef49c2` (worktree `DSH-AI-BRAIN-BACKEND-phase0`, clean). This is `main` (`754eaef`) plus one commit. |
| Frontend | `main` @ `8749a64` (clean, except the two new Step 5.5 docs) |
| Integration database | `dsh_ai_brain_integration`, new, in the local Docker Postgres 18 (`127.0.0.1:5433`) |
| Migration revision | `0012_conversation_turns (head)`: the full chain `0001 → 0012` applied to the empty database |
| Local API URL | `http://127.0.0.1:8001/api/v1` (uvicorn started from the worktree, which has no `.env`) |
| Backend settings | passed explicitly in the process environment: `APP_ENV=development`, `CONVERSATION_ASSISTANT_ENABLED=false`, `CONVERSATION_RETENTION_DAYS=30`, `CONVERSATION_USER_MESSAGES_PER_MINUTE=20`, `CORS_ORIGINS=http://localhost:5174,http://127.0.0.1:5174`, a freshly generated `SECRET_KEY`, `DATABASE_URL` → the integration database only. A guard refused to run unless the host was `127.0.0.1` and the database `dsh_ai_brain_integration`. |
| Frontend under test | production bundle built with `VITE_API_BASE_URL=http://localhost:8001` (process environment; `.env.local` untouched) into the scratchpad, served by `vite preview` on `http://localhost:5174` |
| Test users | created through the app, not SQL: a super admin (the `create_super_admin` functions), then members A and B, a coach (no `conversations.use`), and a member C for the demotion test, all via `POST /auth/register` |

Why preview instead of a second dev server: a Vite dev server for this project was already running
on 5173 (not started by me), and Vite's command lock refuses a second one. The lock was not
bypassed. The existing servers on 8000 (two uvicorn instances from the backend `main` checkout) and
5173 were left untouched, and no request was sent to them.

## 2. Integration results

Evidence comes from real HTTP requests (`integration_api_tests.py`, 75 checks) and real browser
journeys (`integration_browser.cjs`, headless Chrome, 37 checks). Both scripts are in the session
scratchpad, outside the repositories.

| Area | Status | Evidence |
| --- | --- | --- |
| Authentication | PASS | Login through the real form (browser) and API: 200, HttpOnly refresh cookie (`Path=/api/v1/auth`, `SameSite=strict`, `Secure`). Refresh: 200 with the cookie; 403 `csrf_rejected` without the CSRF header or from a foreign origin; 401 without a cookie. Expired token, tampered signature and a token signed with another key: all 401. |
| Conversation creation | PASS | API 201 (empty, active); browser "New conversation" opens `/conversations/{uuid}`; owner delete 204 |
| Conversation listing | PASS | Own list contains it; member B's list does not; super admin's list does not |
| Conversation history | PASS | History loads in the browser after in-app navigation and after reload. Unknown id 404, malformed id 422. A deleted conversation, its history and a second delete: all 404. |
| Message sending | PASS | 201; persisted once with its `client_message_id`; duplicate id → 409 `duplicate_message` naming the stored message (`turn_id: null`), stored once; control character → 422 |
| Capabilities API | PASS | No token 401, garbage token 401, coach 403, member 200 with exactly `{assistant_replies: false, message_max_chars: 4000}`, `Cache-Control: no-store`, `Allow-Origin` for the frontend origin; a foreign-origin preflight is refused |
| Message length validation | PASS | The frontend rule and the backend agree on empty, whitespace-only, 3999, 4000, 4001, and 4000 with surrounding whitespace (trimmed on store), and on 2000 emoji. 2001 emoji: frontend blocks, backend accepts. This is the expected UTF-16 vs code-point difference: the frontend is stricter, never looser. Browser: counter "3,601 / 4,000", 4000 allowed, 4001 explained, Send disabled, Enter sends nothing; backend independently 422. |
| Assistant disabled behaviour | PASS | Every send returned `turn: null`, `assistant_message: null`. The integration DB holds 0 turns across 60 messages. The browser shows the unavailable notice before the first send, with no assistant bubble and no processing indicator. |
| Latest-turn endpoint | PASS | 200 `{turn: null, assistant_message: null}` for own conversation (also read by the browser on open and on reload); unknown conversation 404; other user 404; unknown turn 404; malformed turn id 422 |
| Retry behaviour | PASS (disabled path only) | 409 `assistant_disabled`; coach 403. Retrying a real failed turn is **NOT TESTED**: no turn can exist with the assistant disabled. See issue 2. |
| Cancel behaviour | NOT TESTED (eligible turn) / PASS (refusals) | No pending or processing turn can exist with the assistant disabled. Unknown turn 404; another user's conversation 404. |
| Rate limiting | PASS | 20 accepted, the 21st 429 `rate_limited`; the refused message was not stored; per user (A unaffected); browser: real 429 shown as "Please wait 56 seconds and try again", message kept with Send again / Edit |
| CORS Retry-After | PASS | `Retry-After: 60` (57 in the browser run); `Access-Control-Expose-Headers: X-Request-ID, Retry-After`; `Allow-Origin` on the 429; the browser read the header and displayed the matching wait |
| Browser reload | PASS | Session restored from the cookie (no login page), history reloaded, capabilities fetched again (1 → 2), latest turn read (200, no turn), notice shown |
| Authorization | PASS | Other member: 404 on GET, history, latest turn, send and delete. Super admin: 404 on another user's conversation, history, latest turn and delete (no admin bypass). Coach: 403. Member C demoted to coach **while signed in**: their next send got 403 at once, and the browser showed "Your account cannot use conversations." Permissions come from PostgreSQL on each request. |

### Journey summary (browser, real backend unless marked)

| Journey | Result |
| --- | --- |
| 1. New conversation | PASS: notice before the first message, send 201, no fake reply |
| 2. Existing conversation | PASS: history loads, notice shown, second send 201, capabilities fetched once across screens |
| 3. Browser reload | PASS |
| 4. Message limit | PASS |
| 5. 401 | PASS (real): refresh cookie removed, reload → refresh 401 → sign-in page |
| 5. 403 | PASS (real): role removed in the database mid-session |
| 5. 404 | PASS (real): unknown conversation → "This conversation was not found…" |
| 5. 409 | PASS (real backend 409): the first send reached the backend but its answer was dropped in transit (interception); "Send again" reused the id, the backend answered 409 `duplicate_message`, and the UI reconciled to one copy with no error |
| 5. 429 | PASS (real) |
| 5. Network failure | PASS (**SYNTHETIC**: capabilities request aborted by interception): explained, not shown as available, sending possible |
| 5. Invalid response | PASS (**SYNTHETIC**: malformed capabilities injected): explained, not shown as available, sending possible |

No raw backend message, request id or internal id appeared in any checked page. Screenshots are
in the scratchpad (`integration_shots/`).

## 3. Test results

| Suite | Kind | Result |
| --- | --- | --- |
| Real HTTP checks (`integration_api_tests.py`) | **new integration** | 75 checks: 74 PASS, 1 FAIL. The failure was the test client, not the backend: `httpx` does not send a `Secure` cookie over `http://`. Re-checked by sending the cookie as a browser does: 200 (and confirmed in the browser in Journey 3). |
| Browser journeys (`integration_browser.cjs`) | **new integration + manual-equivalent browser verification** | 37/37 PASS on the second run. The first run had 2 failures from my script: it used `page.goto` (a full page load) where in-app navigation was meant, and it counted the notice before it rendered. |
| Backend full suite | existing | **2638 passed, 3 skipped** in 11:04 (skips: one POSIX-only test, two bge-m3 model tests). It ran on `dsh_ai_brain_test` and includes the conversation API, auth and authorization, persistence, turn lifecycle and rate-limit tests. |
| Backend `ruff check .` | existing | All checks passed |
| Backend `ruff format --check .` | existing | Python clean; 4 Markdown docs would be reformatted (issue 3) |
| Frontend conversation tests | existing (mocked) | 7 files, 193 passed |
| Frontend full suite | existing (mocked) | 24 files, 339 passed |
| TypeScript `tsc -b` | existing | clean |
| oxlint | existing | 0 warnings, 0 errors |
| Production build | existing | OK |

**Not possible while the assistant is disabled:** completed, failed, processing and pending turns;
retry of a failed turn; cancel of an in-flight turn; latest-turn restoration of a real turn; the
`turn_in_progress` conflict. These were not forced, and no database state was fabricated.

## 4. Issues found

| # | Description | Root cause | Severity | Component | Recommendation | Fixed |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | No integration defect between frontend and backend was found | — | — | — | — | — |
| 2 | With the assistant disabled, `POST …/retry` answers 409 `assistant_disabled` for **any** conversation id, including another user's or an unknown one, before ownership is checked | `turns.retry_turn` checks the setting first, by design ("nothing is touched") | Low (informational). It reveals nothing about whether the conversation exists or who owns it, because the answer is identical for every id. | backend `turns.retry_turn` | Optionally check visibility first, so other users get 404 as on every other route. Not required for safety. | No (backend out of scope) |
| 3 | `ruff format --check` flags 4 Markdown docs; the B5 report said 3 | The fourth is `docs/architecture/PHASE_1_2_CONVERSATION_API_ENHANCEMENTS_REPORT.md`, which I wrote in B5 after running the format check | Low (docs only; Python is clean) | backend docs | Run `ruff format` on the 4 docs, or exclude Markdown, in a separate change | No (no backend changes in this step) |
| 4 | After a mid-session 403, the capabilities notice still says messaging is available | Capabilities describe the product, not the user; a 403 does not refresh them | Low (UX) | frontend | Optionally show a page-level "no access" state after a 403 on send | No |
| 5 | Qdrant reported "down" at the integration backend's startup | Its API key was deliberately not passed, to avoid copying secrets; conversations do not use Qdrant | None for this scope | environment | — | n/a |
| 6 | A second Vite dev server could not start | Vite's command lock, because of the existing 5173 server (not mine) | None | environment | Used a built bundle with `vite preview` instead | n/a |

## 5. Database safety

- **`dsh_ai_brain` (dev) was not modified.** Its revision is still `0009_agent_authorization` and it has no `conversations` table. Its newest user and newest refresh session both date from 2026-12-28, so there was no write today.
- **Neon was not accessed.** The integration backend ran from the worktree, which has no `.env`. `DATABASE_URL` was set explicitly to `127.0.0.1:5433/dsh_ai_brain_integration`, and a guard refused anything else. The server log contains no database URL and no mention of Neon. No request was sent to the port-8000 servers, which use the main checkout's `.env`.
- **Production was not accessed.**
- **The integration database was used separately.** It was created new, migrated `0001 → 0012`, and now holds the integration users, 5 conversations, 60 messages and 0 turns. `dsh_ai_brain_test` was used only by the existing backend suite, which resets it as in earlier steps. `dsh_ai_brain_benchmark` and `dsh_ai_brain_e2e_test` were not touched.
- **No secrets were exposed.** The integration `SECRET_KEY` and passwords were generated fresh into a scratchpad file outside both repositories and never printed. The server log contains none of them, no bearer tokens and no message content; it logs method, path and status only. The local Postgres password was read from the main `.env` by script and never printed.

## 6. Final assessment

**Integration successful with known limitations.**

Every frontend–backend interaction that can occur with the assistant disabled was exercised
over real HTTP and in a real browser, and all of it behaved as the contracts describe:
- authentication and session restore;
- conversation management;
- message sending, duplicate handling and length limits;
- capabilities, latest turn, and the retry and cancel refusals;
- rate limiting with `Retry-After` through CORS;
- cross-user, permission and live-demotion authorization.

No integration defect was found. The limitation is the turn lifecycle with a working assistant:
completed, failed and in-flight turns, a real retry, and a real cancel. These cannot occur while
`CONVERSATION_ASSISTANT_ENABLED=false`, and remain verified only by mocked frontend tests and
backend unit and integration tests.

### Left running (started by me)

- integration backend `127.0.0.1:8001` (uvicorn PID 17112);
- integration frontend `localhost:5174` (`vite preview` PID 7792);
- the `dsh_ai_brain_integration` database.

They are kept for review and can be stopped and dropped on request. The servers on 8000 and 5173
were not started by me and were not touched.
