# Phase 1.3 Step 5.5 — Integration Audit (Phase A)

Date: 2026-12-29. Read-only audit. No database was created, no migration was run, no server was
started or stopped, and no request was sent to any running backend. No credentials appear in this
document. Configuration values are reported by **host category only**.

## 1. Repositories

### Frontend

| Item | Actual |
| --- | --- |
| Path | `DSH-AI-BRAIN-FRONTEND` |
| Branch | `main` |
| HEAD | `8749a64` "Integrate conversation capabilities (Phase 1.3 Step 5.4)", matching the expected commit |
| Working tree | clean |
| Step 5.4 | present: `getCapabilities`, `useCapabilities`, `CapabilitiesNotice`, dynamic `maxChars` |
| API base URL | `VITE_API_BASE_URL` in `.env.local` (gitignored) → host `localhost`, port `8000`. The client appends `/api/v1` (`API_V1_URL`). |
| Auth | Bearer access token kept in memory; refresh via an HttpOnly cookie (`withCredentials: true` on the auth client); one refresh retry on 401 |
| Tests (last run, Step 5.4) | 24 files, 339 passed, all against mocked APIs |

### Backend

| Item | Actual |
| --- | --- |
| Main checkout | `DSH-AI-BRAIN-BACKEND`, branch `main`, HEAD `754eaef`, clean. **Not to be touched.** |
| Conversation worktree | `DSH-AI-BRAIN-BACKEND-phase0`, branch `phase-1.2-conversation-intelligence`, HEAD `4ef49c2`, clean |
| Remote | `origin/phase-1.2-conversation-intelligence` = `4ef49c2`, so local and remote match. `origin/main` = `754eaef`. |
| Is `4ef49c2` included? | Yes, it is the branch HEAD |
| Relation to `main` | The merge base of `main` and the branch is `754eaef`, so the branch is **`main` plus exactly one commit (`4ef49c2`)**. Every other conversation change (migrations 0010–0012, turns, rate limit, purge) is already on `main`. |
| Later commits with required changes | None. Nothing exists after `4ef49c2` on the branch or its remote. |

**Change since earlier reports.** Local `main` was previously 17 commits ahead of `origin/main`.
`origin/main` is now `754eaef`, so `main` has since been pushed by someone other than me.

### Backend API on the branch (from `app/api/v1/endpoints/conversations.py`)

`POST/GET /conversations`, `GET /conversations/capabilities`, `GET/DELETE /conversations/{id}`,
`GET/POST /conversations/{id}/messages`, `GET /conversations/{id}/turns/latest`,
`GET /conversations/{id}/turns/{turn_id}`, `POST …/retry`, `POST …/cancel`.

These routes are present in code. Whether they answer over HTTP is **not yet verified** (Phase C).

## 2. Migrations

Single linear chain, one head:

```
0001_auth_schema → 0002_seed_roles_permissions → 0003_kms_schema → 0004_kms_seed
→ 0005_website_crawling → 0006_content_extraction → 0007_chunking_embeddings
→ 0008_qdrant_indexing → 0009_agent_authorization → 0010_audit_logs_append_only
→ 0011_conversations → 0012_conversation_turns   (head)
```

`alembic/env.py` reads `DATABASE_URL` from application settings, never from `alembic.ini`.

Local Docker Postgres (container `dsh-ai-brain-postgres-1`, PostgreSQL 18, `127.0.0.1:5433`):

| Database | Revision | Role in this step |
| --- | --- | --- |
| `dsh_ai_brain` | `0009_agent_authorization` | dev DB: **must not be modified** |
| `dsh_ai_brain_test` | `0012_conversation_turns` | backend pytest DB (the suite resets it, as in earlier steps) |
| `dsh_ai_brain_benchmark` | `0009_agent_authorization` | untouched |
| `dsh_ai_brain_e2e_test` | `0006_content_extraction` | untouched |
| `dsh_ai_brain_integration` | **does not exist** | to be created in Phase B |

The local role is allowed to create databases. For the new, empty integration database the
required sequence is the full chain `0001 → 0012`.

## 3. Configuration and dependencies

- **Backend `.env`** (main checkout only; the worktree has none):
  - 36 variables.
  - `APP_ENV=development`.
  - `CORS_ORIGINS` lists `localhost:5173` and `127.0.0.1:5173`.
  - `CONVERSATION_*` is not set, so the code defaults apply: assistant disabled, retention 30 days, 20 messages per minute, 4000 characters.
  - **`DATABASE_URL` points at Neon (remote).** Any backend process started from the main checkout's folder uses Neon.
- **Settings loading:** `pydantic-settings` with `env_file=".env"` relative to the working directory. The worktree has no `.env`, so a process started there reads only its own environment.
- **Roles** (seed 0002, plus 0011 for conversations):
  - `conversations.use` is granted to `member`, `owner`, `admin` and `super_admin`.
  - `coach` lacks it, which makes it the natural "no permission" user.
- **User bootstrap:**
  - `scripts/create_super_admin.py` creates the first super admin.
  - Further users come from `POST /auth/register`, which is admin-only.
  - No direct SQL writes are needed.
- **Services:** Postgres and Qdrant containers are healthy. Qdrant is not needed for conversations.

## 4. Running processes (not started by me)

| Port | Process | Started | Notes |
| --- | --- | --- | --- |
| 127.0.0.1:8000 | uvicorn `app.main:app --reload`, main checkout venv | 11:17 | **Two listeners on the same port** |
| 127.0.0.1:8000 | uvicorn `app.main:app --reload`, main checkout venv | 11:21 | (second instance) |
| [::1]:5173 | Vite dev server (this frontend) | 11:15 | uses `.env.local` → `localhost:8000` |

## 5. Risks

1. **Two backends on port 8000, likely against Neon.** Both run from the main checkout, whose `.env` database is Neon. The same duplicate-bind situation happened in an earlier step. I sent **no requests** to them, because a request could make them query Neon. They are on `main` (`754eaef`), which lacks `4ef49c2`, so capabilities and latest-turn would return 404 there. The integration run must not use port 8000 or the 5173 dev server.
2. **Neon via `.env`.** Starting the backend from the main checkout would pick up Neon. Mitigation: start it from the worktree, which has no `.env`, with every setting passed explicitly in the process environment and `DATABASE_URL` pointing at `127.0.0.1:5433/dsh_ai_brain_integration`. Confirm the host and database name before migrating.
3. **Secrets.** Integration needs its own `SECRET_KEY` and admin password. Both will be generated fresh, held in a file in the session scratchpad (outside both repositories), never printed, and never copied from `.env`.
4. **Things not testable with the assistant disabled.** Completed, failed, processing and pending turns cannot arise:
   - sends return `turn: null`;
   - `GET /turns/latest` returns `{turn: null, …}`;
   - retry can only be checked as 409 `assistant_disabled` or 404;
   - cancel can only be checked against unknown or other-user ids (404), because no eligible turn can exist.

   These will be reported as NOT TESTED, not forced.
5. **Rate limit.** 20 messages per minute **per user**, checked before duplicate detection. The default setting is enough to trigger a 429, so no configuration change is needed. Later tests must use another user or wait 60 s.
6. **Login throttling** (`LOGIN_MAX_FAILURES_*`): keep invalid-credential tests few.
7. **Length counting.** The frontend counts UTF-16 units and the backend counts code points. Non-BMP characters make the frontend stricter. Expect this, and record it.
8. **Backend full suite.** It resets `dsh_ai_brain_test` (existing behaviour). `conftest` refuses any non-local database or one whose name doesn't end in `_test`.

## 6. Proposed integration plan (Phases B–H)

- **B. Database:**
  1. `CREATE DATABASE dsh_ai_brain_integration` in the local container, after checking name, host and connection.
  2. Run `alembic upgrade head` from the worktree, with `DATABASE_URL` pointing only at it.
  3. Verify the revision is `0012` and that the conversation tables, indexes and constraints exist.
  4. Re-check that `dsh_ai_brain` is still at `0009` and unchanged.
- **C. Backend:**
  - Start uvicorn from the worktree on **127.0.0.1:8001** (not 8000) with explicit env:
    - `APP_ENV=development`
    - `CONVERSATION_ASSISTANT_ENABLED=false`
    - `CONVERSATION_RETENTION_DAYS=30`
    - `CONVERSATION_USER_MESSAGES_PER_MINUTE=20`
    - `CORS_ORIGINS=http://localhost:5174`
  - Bootstrap users: a super admin via the script; member A, member B and a coach via `/auth/register`.
- **D. Real HTTP tests:** a scripted client (Python `httpx` from the backend venv) covering D1–D7. Assertions are recorded with response codes and headers only, never with tokens.
- **E. Browser:**
  - Run a second Vite instance on **5174** with `VITE_API_BASE_URL=http://localhost:8001` set in the process environment. The `.env.local` file stays unchanged.
  - Drive Journeys 1–5 with Playwright (headless Chromium, as in Step 4's visual check) and take screenshots.
- **F. Automated suites:**
  - Backend: full pytest on `dsh_ai_brain_test`, plus `ruff check` and `ruff format --check`.
  - Frontend: vitest, `tsc -b`, oxlint and build.
  - Existing tests, new integration tests and browser checks are reported separately.
- **G/H.** Security review and final report, then stop only the processes I started, by PID.

## 7. Decisions needed before Phase B

1. **Approval to create `dsh_ai_brain_integration`** in the local Docker Postgres and migrate it `0001 → 0012`. It is a new, empty database; no existing database is touched.
2. **The two uvicorn instances on port 8000.** Leave them running, which the plan works around by using 8001 and 5174, or should they be stopped? I did not start them and will not stop them without your instruction.
