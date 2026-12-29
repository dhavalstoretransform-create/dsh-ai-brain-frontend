# Phase 1.3 – Production Deployment Readiness & Environment Alignment Audit

**Type:** read-only audit (Step 5.12). **Date:** 2026-12-29.
**Scope:** whether frontend `2fb3d8c` and the backend (live `754eaef`, local `d4ac0f4`) can work together in production.

**Labels used in this report:**

| Label | Meaning |
|---|---|
| **VERIFIED** | Confirmed by evidence quoted in this report |
| **NOT VERIFIED** | Strongly indicated, but not proven |
| **UNKNOWN** | Needs access this audit did not have |
| **NOT APPLICABLE** | Does not apply here |

---

## 1. Executive summary

Production is **not working today**, and the reason is not only the API mismatch the closure audit expected. Three problems are verified:

1. **The production frontend is a blank page (VERIFIED).** The Vercel production deployment of `2fb3d8c` was built without `VITE_API_BASE_URL`. `src/config/env.ts` throws while the page loads, React never mounts, and the page makes no API request at all.
2. **The production backend address returns 500 on every path (VERIFIED).** `https://dsh-ai-brain-backend.vercel.app` answers `500 FUNCTION_INVOCATION_FAILED` for `/`, `/api/v1/health` and `/docs`. `/` is a static route that touches no dependency, so the Python function fails before it can serve anything. The cause is UNKNOWN; it needs the Vercel function logs.
3. **Opening or reloading any page other than `/` returns 404 (VERIFIED).** The frontend has no single-page-app rewrite on Vercel, so `/conversations` gives a Vercel 404.

On top of these:
- The **API contract mismatch** is real in code: the live `754eaef` has no `capabilities` or `turns/latest` routes, and the frontend calls both. Today it is hidden by problems 1 and 2.
- The frontend has **no custom domain** (VERIFIED from the build metadata). The deployment plan says the refresh cookie needs one.
- The **Neon migration level**, `CRON_SECRET` and the production assistant setting are **UNKNOWN**. No Vercel or Neon access was available, and none was attempted.

**Pushing backend `main` now would not fix production.** It changes no settings and no migrations, and the backend function already fails to start under its current configuration.

---

## 2. Git state verification (VERIFIED)

| Repository | Branch | HEAD | `origin/main` (checked with `git ls-remote`) | Ahead / behind | Working tree |
|---|---|---|---|---|---|
| Backend `DSH-AI-BRAIN-BACKEND` | `main` | `d4ac0f4` | `754eaef` | 2 / 0, fast-forward (`merge-base --is-ancestor` true) | clean |
| Frontend `DSH-AI-BRAIN-FRONTEND` | `main` | `2fb3d8c` | `2fb3d8c` | 0 / 0 | clean |

**The two unpushed backend commits:**
- `4ef49c2`: latest turn, capabilities, readable `Retry-After`.
- `d4ac0f4`: ownership check before refusing a disabled retry.

**What `754eaef..d4ac0f4` changes in `app/`:**
- 5 files: `endpoints/conversations.py`, `main.py`, `schemas.py`, `turn_service.py`, `turns.py`.
- The changes only add things: 2 routes, 2 response schemas, the `Retry-After` CORS expose header and the retry ordering fix.
- No change to `app/core/config.py`, so no new environment variables.
- No change to `alembic/`, so no new migration.

**Push history** (backend remote-tracking reflog):
- `origin/main` was moved to `754eaef` by a push at 2026-12-29 11:22 IST.
- The feature branch `phase-1.2-conversation-intelligence` received `754eaef` (2026-12-28 18:33 IST), then `4ef49c2` and `d4ac0f4` (2026-12-29).

The frontend remote has only `main`.

---

## 3. Vercel deployment findings

### Sources and what was available

| Source | Available? |
|---|---|
| GitHub commit statuses (public API) | Yes |
| Public, unauthenticated GET requests to the production domains (`curl`) | Yes |
| Headless Chrome load of the public production page | Yes |
| Vercel CLI or dashboard | **No.** `vercel` is not installed, there is no `com.vercel.cli` login folder and no `.vercel` link folder in either repository. |
| Vercel API token | **No** |
| Neon CLI or credentials | **No** (none used) |

**Evidence files**, kept outside the repositories in the session scratch folder `…/scratchpad/s512/`:
- `index.html` and `bundle.js` (the live frontend);
- `load.cjs` (the browser check);
- `prod_frontend.png`.

### Answers to the Phase B questions

| # | Question | Finding | Label |
|---|---|---|---|
| 1 | Which Vercel project hosts the frontend? | `dsh-ai-brain-frontend` in team `dhavalstoretransform-9882s-projects`. Project id `prj_IJNEhHBWGd5RT9trCLrwz4SPqnqE`, from the system variables in the bundle and the status link `vercel.com/dhavalstoretransform-9882s-projects/dsh-ai-brain-frontend/…`. | VERIFIED |
| 2 | Which Git repository is connected? | `dhavalstoretransform-create/dsh-ai-brain-frontend` (`VITE_VERCEL_GIT_REPO_SLUG`, `_OWNER`, repo id `1501953078`) | VERIFIED |
| 3 | Production branch? | The production build has `VERCEL_ENV=production` and `VERCEL_GIT_COMMIT_REF=main`, so `main` deploys to production. The project setting itself was not seen. | VERIFIED (by effect) |
| 4 | Latest production deployment? | `dpl_4kAwFEx1J3uYqHxEUpqEhJjsMsvP`, served at `dsh-ai-brain-frontend.vercel.app`; status "Deployment has completed" at 2026-12-29T09:07:40Z | VERIFIED |
| 5 | Which commit? | `2fb3d8c4bdffab2a2e992cf0441d2ce3273fcab0` (`VITE_VERCEL_GIT_COMMIT_SHA` in the live bundle) | VERIFIED |
| 6 | Is `2fb3d8c` in production or only a preview? | **Production** (`VITE_VERCEL_ENV=production`, `VITE_VERCEL_TARGET_ENV=production`) | VERIFIED |
| 7 | Earlier deployments preview or production? | Every frontend commit pushed this phase (`acb2208` … `b402b18`) has a Vercel "Deployment has completed" status. They were all on `main`, so they were almost certainly production deployments. | NOT VERIFIED (no deployment list) |
| 8 | Does pushing backend `main` trigger a deployment? | Yes. The push of `754eaef` to `main` (11:22 IST) matches deployment `ErMQb6VQn7kNasfZBvvxN82xo4d1` (05:52Z = 11:22 IST) in project `dsh-ai-brain-backend`. Whether that project's production branch is `main` was not seen, but `main` is Vercel's default and the timing fits. | VERIFIED that a deployment is triggered; production target NOT VERIFIED |
| 9 | Backend hosted by Vercel? | Yes: project `dsh-ai-brain-backend` in the same team, with `vercel.json` at the backend repository root | VERIFIED |
| 10 | Separate backend project? | Yes: `dsh-ai-brain-backend`. Pushes to the feature branch also create deployments there: `C9r1jXnfG9gRVXfSACeTpkpr1Nya` for `754eaef` (28 Dec) and `7s8w1vqHUCuReZMr6hA8BevQm5UR` for `d4ac0f4`. These are presumably previews. | VERIFIED (preview target NOT VERIFIED) |

### Configuration

| Item | Frontend | Backend |
|---|---|---|
| `vercel.json` | **None** (VERIFIED: not in the repository) | Present: `functions.app/main.py.maxDuration = 120`; one cron, `/api/v1/internal/cron/purge-conversations` at `30 3 * * *` (VERIFIED) |
| Build command | Probably the Vite preset, `npm run build` = `tsc -b && vite build` (`package.json`). The project setting was not seen. | Python runtime auto-detection on `app/main.py`; installs from `pyproject.toml` (Step 8.2 §2) |
| Output directory | Vite default `dist` (`vite.config.ts` sets no `outDir`) | NOT APPLICABLE |
| Framework | Vite (the build carries `MODE=production`) | FastAPI, Python; `.python-version` = `3.15` |
| `.vercelignore` | None | None, so the whole repository (tests, docs, evaluation) is uploaded to the build |
| Deployment protection | Generated and team addresses (`dsh-ai-brain-frontend-1l40ajq9b.vercel.app`, `…-dhavalstoretransform-9882s-projects.vercel.app`) answer **302 to `vercel.com/sso-api`**, i.e. Vercel Authentication. The production domain is public. (VERIFIED) | Same: the team address answers 302 to `vercel.com/sso-api` (VERIFIED) |
| SPA fallback | **Missing.** `GET https://dsh-ai-brain-frontend.vercel.app/conversations` gives **404** (VERIFIED) | NOT APPLICABLE |
| Custom domain | **None at build time.** `VITE_VERCEL_PROJECT_PRODUCTION_URL = dsh-ai-brain-frontend.vercel.app`; Vercel puts the shortest custom domain there when one exists. (VERIFIED) | UNKNOWN |
| System variables exposed to the build | Yes: 20 `VITE_VERCEL_*` values are embedded, showing "Automatically expose System Environment Variables" is on. They include git metadata such as the commit author and message. None is a secret, but they are public. (VERIFIED) | NOT APPLICABLE |

---

## 4. Frontend API configuration

| Item | Finding | Label |
|---|---|---|
| Mechanism | Build-time variable only. `src/config/env.ts` is the only reader of `import.meta.env`. `readUrl('VITE_API_BASE_URL')` throws when the value is missing or not an absolute URL. The API client uses `${apiBaseUrl}/api/v1`. | VERIFIED |
| Hardcoded URL | None. The only `http://localhost` strings in the live bundle come from React Router and Axios internals, not API configuration. | VERIFIED |
| Runtime configuration endpoint | None | VERIFIED |
| Development URL | `.env.example`: `VITE_API_BASE_URL=http://localhost:8000`. `.env.local` exists locally (gitignored; not read). | VERIFIED (example) |
| **Production URL** | **Not configured.** The variables embedded in the live bundle have no `VITE_API_BASE_URL`. In headless Chrome, the page threw `Missing required environment variable VITE_API_BASE_URL. See .env.example.`, `#root` had 0 children, the visible text was empty and **no request went to any other host**. | **VERIFIED** |
| Preview URL | UNKNOWN (previews are behind Vercel Authentication) | UNKNOWN |
| Intended production URL | Step 8.2 §5.7: `VITE_API_BASE_URL=https://api.<domain>`. No domain is recorded anywhere in either repository. | VERIFIED (plan only) |

**Conclusion:** the production frontend does not use any backend URL. It fails before sending a single request.

---

## 5. Backend deployment configuration

| # | Item | Finding | Label |
|---|---|---|---|
| 1 | Hosting platform | Vercel, project `dsh-ai-brain-backend` | VERIFIED |
| 2 | Production branch | `main` (by effect, see §3 Q8) | NOT VERIFIED (setting not seen) |
| 3 | Deployment trigger | Git push (Vercel GitHub integration). No GitHub Actions in either repository: `.github/workflows` is absent. | VERIFIED |
| 4 | Build | Vercel Python builder, dependencies from `pyproject.toml` (Step 8.2 §2). No custom build command in `vercel.json`. | VERIFIED (repository) |
| 5 | Start | Serverless function `app/main.py` (`app = create_app()`); no start command | VERIFIED |
| 6 | Required variables | Without a default: `APP_ENV`, `DATABASE_URL` (`postgresql+asyncpg://` only), `SECRET_KEY` (32+ characters). In effect also required: `QDRANT_ENABLED=false`, or else `QDRANT_URL` and `QDRANT_API_KEY` (`app/core/config.py` at `754eaef`). See §8. | VERIFIED (code) |
| 7 | Database connection mode | Planned: Neon **pooled** endpoint with `DATABASE_PGBOUNCER_COMPATIBLE=true` (`app/database/session.py`: no statement caches, no startup `statement_timeout`; `sslmode` taken from the URL) | Configured value UNKNOWN |
| 8 | Health checks | `GET /api/v1/health` (liveness) and `GET /api/v1/health/readiness` (PostgreSQL, plus Qdrant unless disabled; 503 when not ready). The startup dependency check does not stop the app from starting. Vercel has no health-check setting in the repository. | VERIFIED (code) |
| 9 | Rollback | Vercel lets you promote or "instant rollback" to an earlier deployment from the dashboard. Nothing in the repository automates it. Database migrations are not rolled back automatically, and the 0012 downgrade refuses while turns exist. | NOT VERIFIED (platform feature, no access) |

### Live state of the backend

| Request (unauthenticated GET) | Result |
|---|---|
| `https://dsh-ai-brain-backend.vercel.app/` | `500`, `X-Vercel-Error: FUNCTION_INVOCATION_FAILED` |
| `…/api/v1/health` | `500`, `FUNCTION_INVOCATION_FAILED` |
| `…/api/v1/health/ready` | `500`, `FUNCTION_INVOCATION_FAILED` |
| `…/docs` | `500`, `FUNCTION_INVOCATION_FAILED` |

- **Failure: VERIFIED.**
- **That this domain belongs to project `dsh-ai-brain-backend`: NOT VERIFIED.** It matches Vercel's default production domain for that project name, and the response came from a Python function.

Possible causes, all UNKNOWN until someone reads the Vercel function logs for the production deployment. Each would stop `app = create_app()` while the module loads, before any route runs:
- a required variable is missing (`APP_ENV`, `DATABASE_URL`, `SECRET_KEY`);
- `DATABASE_URL` uses Neon's default `postgresql://` scheme, which the validator rejects;
- `QDRANT_ENABLED` is not `false` and no `QDRANT_URL` is set;
- a `CRON_SECRET` shorter than 32 characters, which the validator rejects;
- a production-safety rule fails (`COOKIE_SECURE`, `APP_DEBUG`, wildcard CORS);
- the runtime does not support `.python-version` 3.15, or the dependencies failed to install.

**Will pushing backend `main` trigger a production deployment?** Almost certainly yes; see §3 Q8.

---

## 6. API compatibility matrix

Taken from the route definitions in `app/api/v1/endpoints/conversations.py` and `app/main.py` at each commit, and the frontend's `src/features/conversations/api.ts`. All under `/api/v1`.

| API endpoint | Frontend expects (`api.ts`) | Live backend `754eaef` | Local backend `d4ac0f4` | Result |
|---|---|---|---|---|
| Create conversation | `POST /conversations` (l.230) | Yes (l.45) | Yes | Compatible |
| List conversations | `GET /conversations` (l.218) | Yes (l.61) | Yes | Compatible |
| Conversation detail | `GET /conversations/{id}` (l.237) | Yes (l.68) | Yes | Compatible |
| Delete conversation | `DELETE /conversations/{id}` (l.243) | Yes (l.77) | Yes | Compatible |
| Message history | `GET /conversations/{id}/messages` (l.253) | Yes (l.85) | Yes | Compatible |
| Send message | `POST /conversations/{id}/messages` (l.273) | Yes (l.96), same `TurnResponse` schema | Yes | Compatible |
| **Capabilities** | `GET /conversations/capabilities` (l.202) | **No route.** It matches `GET /{conversation_id}` and fails UUID validation with 422 (after authentication). | Yes (l.74) | **Incompatible with live** |
| **Latest turn** | `GET /conversations/{id}/turns/latest` (l.334) | **No route.** It matches `/turns/{turn_id}`, so 422. | Yes (l.142) | **Incompatible with live** |
| Turn status | `GET /conversations/{id}/turns/{turn_id}` (l.353) | Yes (l.121) | Yes | Compatible |
| Retry | `POST …/turns/{turn_id}/retry` (l.367) | Yes (l.128). With the assistant disabled, it answers 409 before checking ownership. | Yes; 404 for turns the caller cannot see, then 409 | Compatible; the live version leaks the existence of a turn id through a 409 (low) |
| Cancel | `POST …/turns/{turn_id}/cancel` (l.381) | Yes (l.144) | Yes | Compatible |
| `Retry-After` readable cross-origin | Frontend reads it for 429 | **No**: `expose_headers=[X-Request-ID]` | Yes: `[X-Request-ID, Retry-After]` | Degraded on live (generic wait message) |

Effect on the live backend, from the Step 5.7 F2 analysis:
- a permanent "could not check whether assistant replies are available" notice;
- a "latest reply status could not be loaded" alert on every conversation;
- messaging itself works.

`d4ac0f4` serves everything the frontend calls.

---

## 7. Neon database migration readiness

### Repository facts (VERIFIED)

- **Chain:** linear, `0001_auth_schema` → … → `0011_conversations` → `0012_conversation_turns`. Head = `0012_conversation_turns`. The migrations are identical at `754eaef` and `d4ac0f4`.
- **`754eaef` already depends on 0012.** `service.store_turn` (the message path while the assistant is disabled) calls `turn_service.release_expired_turn`, and through `in_flight_turn` it queries `conversation_turns` (`app/modules/conversation/service.py` l.223–225, l.291–299). Without 0012, every message send fails.
- **What 0012 creates** (`alembic/versions/2026_12_28_1200-0012_conversation_turns.py`):
  - unique constraint `uq_conversation_messages_conversation_id_id` on `conversation_messages`;
  - table `conversation_turns`: 17 columns, primary key `pk_conversation_turns`;
  - 11 check constraints, including `ck_conversation_turns_distinct_messages`;
  - foreign keys: `fk_conversation_turns_conversation_id_conversations` (`ON DELETE CASCADE`), `fk_conversation_turns_user_message`, `fk_conversation_turns_assistant_message`;
  - 6 indexes: `uq_conversation_turns_user_message`, `uq_conversation_turns_assistant_message` (partial), `uq_conversation_turns_in_flight` (partial, pending/processing), `ix_conversation_turns_conversation_created`, `ix_conversation_turns_claimable` (partial), `ix_conversation_turns_lease` (partial);
  - function `conversation_turns_guard` and trigger `trg_conversation_turns_guard`.
- **Downgrade:** refuses with `RuntimeError` while any turn row exists. Otherwise it drops the trigger, function, indexes, table and the added unique constraint.
- **Who runs migrations:** the owner, by hand, against Neon's direct endpoint (Step 8.2 §5.4). Vercel never runs them.

### Production status

| Requirement | Expected | Production status | Evidence |
|---|---|---|---|
| Migration 0012 | `alembic_version = 0012_conversation_turns` | **UNKNOWN** | No Neon access; no recorded production migration history in either repository |
| `conversation_turns` | Present | **UNKNOWN** | Same |
| Required indexes | 6 named above, plus the primary key | **UNKNOWN** | Same |
| Turn constraints | 11 checks + 3 foreign keys + `uq_conversation_messages_conversation_id_id` | **UNKNOWN** | Same |
| Turn guard trigger | `trg_conversation_turns_guard` | **UNKNOWN** | Same |
| Role `statement_timeout` (pooler) | `30s` on the API role | **UNKNOWN** | Step 8.2 §5.3 |
| Backup / point-in-time restore | Window covers the change | **UNKNOWN** | Neon project settings |

### Read-only checks for an authorised operator

Use the Neon SQL editor or a read-only role, and do not paste connection strings anywhere.

```sql
SELECT version_num FROM alembic_version;                                   -- expect 0012_conversation_turns
SELECT to_regclass('public.conversation_turns');                           -- expect conversation_turns
SELECT indexname FROM pg_indexes WHERE tablename = 'conversation_turns' ORDER BY 1;  -- expect 7 incl. pk
SELECT contype, count(*) FROM pg_constraint
 WHERE conrelid = 'public.conversation_turns'::regclass GROUP BY 1;        -- expect c=11, f=3, p=1
SELECT conname FROM pg_constraint WHERE conname = 'uq_conversation_messages_conversation_id_id';
SELECT tgname, tgenabled FROM pg_trigger WHERE tgname = 'trg_conversation_turns_guard';  -- expect 1 row, 'O'
SELECT rolname, rolconfig FROM pg_roles WHERE rolname = current_user;      -- expect statement_timeout=30s for the API role
```

Then, in the Neon console, confirm the point-in-time restore window and which branch production uses.

---

## 8. Environment variable audit

Names only; no values were seen or printed. "Production" means the Vercel Production scope. Every production value is **UNKNOWN**, because no Vercel access was available, except `VITE_API_BASE_URL`, which the live bundle shows is missing.

### Backend (`app/core/config.py`)

| Variable | Required? | Consumed in | Production confirmed? | Safe to expose? | Notes |
|---|---|---|---|---|---|
| `APP_ENV` | Required (no default) | `config.py`, `main.py` (docs hidden in production), logging | UNKNOWN | Yes | Must be `production` |
| `APP_DEBUG` | Optional (false) | `config.py`; production refuses true | UNKNOWN | Yes | |
| `DATABASE_URL` | Required | `app/database/session.py` | UNKNOWN | **No (secret)** | Must start `postgresql+asyncpg://`; Neon's default `postgresql://` is rejected at startup |
| `DATABASE_PGBOUNCER_COMPATIBLE` | Optional (false); `true` needed on the pooler | `session.py` | UNKNOWN | Yes | |
| `DATABASE_STATEMENT_TIMEOUT_SECONDS` | Optional (30) | `session.py` (`command_timeout`; startup setting left out under the pooler) | UNKNOWN | Yes | Server-side timeout needs `ALTER ROLE` (§7) |
| `DATABASE_CONNECT_TIMEOUT_SECONDS`, `DATABASE_POOL_SIZE`, `DATABASE_MAX_OVERFLOW` | Optional | `session.py` | UNKNOWN | Yes | Plan: 10, 2, 3 |
| SSL | Through `?sslmode=` in `DATABASE_URL` | `session.split_database_url` | UNKNOWN | (inside a secret) | |
| `SECRET_KEY` (JWT signing) | Required, 32+ characters | auth | UNKNOWN | **No (secret)** | |
| `JWT_ALGORITHM`, `ACCESS_TOKEN_EXPIRE_MINUTES` (≤15), `REFRESH_TOKEN_EXPIRE_DAYS` | Optional | auth | UNKNOWN | Yes | |
| `COOKIE_SECURE` | Optional (true); production refuses false | auth | UNKNOWN | Yes | |
| `COOKIE_SAMESITE` (`strict`), `COOKIE_DOMAIN`, `REFRESH_COOKIE_NAME` | Optional | auth | UNKNOWN | Yes | Strict cookie needs a shared registrable domain (Step 8.2 §1) |
| `CORS_ORIGINS` | In practice required (production refuses `*`) | `main.py` | UNKNOWN | Yes | Must contain the exact production frontend origin |
| `QDRANT_ENABLED` | Must be `false` unless Qdrant settings exist | `config.py`, `main.py` | UNKNOWN | Yes | Defaults to true, so leaving it unset needs `QDRANT_URL` |
| `QDRANT_URL`, `QDRANT_API_KEY` | Only when Qdrant is enabled | Qdrant client | UNKNOWN | URL yes; **key no** | |
| `UPLOADS_ENABLED` | Should be `false` on Vercel | `knowledge_documents.py` | UNKNOWN | Yes | |
| `CONVERSATION_ASSISTANT_ENABLED` | Optional (**default false**) | `turns.py`, capabilities | UNKNOWN | Yes | Must be false; production does not enforce it |
| `CONVERSATION_RETENTION_DAYS` | Optional (30) | `service.py`, purge | UNKNOWN | Yes | |
| `CONVERSATION_USER_MESSAGES_PER_MINUTE` | Optional (20) | `rate_limit.py` | UNKNOWN | Yes | |
| `CRON_SECRET` | Optional; without it the cron endpoint answers 404 and **no purge runs** | `endpoints/cron.py` | UNKNOWN | **No (secret)** | Fewer than 32 characters makes startup fail |
| `CRON_PURGE_TIME_BUDGET_SECONDS` | Optional (60) | `cron.py` | UNKNOWN | Yes | Below `maxDuration` 120 |
| `EMBEDDING_PROVIDER` | Leave unset | config | UNKNOWN | Yes | Production refuses `fake` |

### Frontend

| Variable | Required? | Consumed in | Production confirmed? | Safe to expose? | Notes |
|---|---|---|---|---|---|
| `VITE_API_BASE_URL` | **Required** | `src/config/env.ts` | **VERIFIED MISSING** in production build `dpl_4kAw…` | Yes (public in the bundle by design) | Root cause of the blank page |
| `VITE_VERCEL_*` (20 system variables) | Not used by the code | (embedded automatically) | VERIFIED present | Yes, but they publish git author and commit message | Informational |

**Assistant safety in production:**
- The code default is `false`, and nothing in the repository sets it to true.
- The production value is **UNKNOWN**.
- The backend does not start at all today (§5), so no assistant reply can run in production right now (VERIFIED by the 500s).
- No setting was changed.

---

## 9. Operational readiness

### Conversation purge

| Item | Finding | Label |
|---|---|---|
| Endpoint | `GET /api/v1/internal/cron/purge-conversations`, hidden from OpenAPI | VERIFIED |
| Schedule | `30 3 * * *` (03:30 UTC daily), `vercel.json` | VERIFIED |
| Authorisation | 404 when `CRON_SECRET` is unset. Otherwise `Authorization: Bearer <secret>` compared in constant time; 401 when wrong or missing; user tokens not accepted. | VERIFIED (code) |
| Behaviour | Batches committed one at a time, each with an audit event. Stops starting batches after `CRON_PURGE_TIME_BUDGET_SECONDS`. Safe if two runs overlap. Skips conversations whose turn holds a live lease. | VERIFIED (code) |
| `CRON_SECRET` configured | — | **UNKNOWN** |
| Runs happening | The backend returns 500 on every path, so any cron call fails today | VERIFIED (by the 500s) |
| Failure visibility | Only Vercel's Cron Jobs page and function logs. Vercel does not retry, and there is no alert. | VERIFIED (repository has none) |

### Timeouts

| Setting | Value | Compatible? |
|---|---|---|
| Vercel `maxDuration` | 120 s (`vercel.json`) | — |
| `CONVERSATION_TURN_TIMEOUT_SECONDS` | 60 (must be below the lease; enforced) | Yes |
| `CONVERSATION_TURN_LEASE_SECONDS` | 120 | Yes. Equal to `maxDuration`: a turn cut off by Vercel is recovered once its lease ends (O6 or the recovery command). Only matters when the assistant is enabled. |
| `CRON_PURGE_TIME_BUDGET_SECONDS` | 60 | Yes (below 120) |
| Database `command_timeout` | 30 s client side; server side needs a role setting under the pooler | Role setting UNKNOWN |
| Frontend request timeouts | 15 s default; 90 s for send and retry (`api.ts` `TURN_REQUEST_TIMEOUT_MS`) | Yes |
| Reverse proxy / shutdown | Vercel-managed; the shutdown part of the lifespan may not run on serverless | NOT APPLICABLE while the assistant is disabled |
| Neon cold start | Connect timeout planned at 10 s; the first request on a new instance can be slow | UNKNOWN |

### Rate limiting

| Item | Finding | Label |
|---|---|---|
| Per-user message limit | Counted per user in PostgreSQL (advisory lock; `CONVERSATION_USER_MESSAGES_PER_MINUTE`, default 20). Does not depend on the client IP. | VERIFIED (code) |
| 429 response | `rate_limited` with `Retry-After` | VERIFIED (code; F3 live test) |
| `Retry-After` through CORS | Exposed only at `d4ac0f4`; **not exposed at live `754eaef`** | VERIFIED (code) |
| Client IP | `app/core/client.py` uses `request.client.host`; it trusts forwarded headers only through uvicorn's `--proxy-headers`, which does not apply on Vercel. The address Vercel's Python runtime reports is UNKNOWN. It affects the per-IP login limit and the IPs in audit logs, not the message limit. | UNKNOWN (Step 8.2 §6 check) |

### Observability

- **Logs:** JSON in production (`configure_logging`) with secrets redacted. Conversation logs carry codes, durations and turn IDs, never content (F3).
- **Health:** `/api/v1/health` and `/api/v1/health/readiness`.
- **Missing:** metrics and alerts (known limitation, Step 7 §12.5).
- **Recovery command:** not scheduled, and not needed while the assistant is disabled.
- **Vercel Analytics and Speed Insights:** the frontend build carries their client settings (`VITE_VERCEL_OBSERVABILITY_CLIENT_CONFIG`), so they appear to be on.

---

## 10. Risk register

**Type:**

| Code | Meaning |
|---|---|
| VCP | Verified configuration problem |
| ME | Missing evidence |
| PR | Potential risk |
| KL | Known application limitation |

| ID | Severity | Type | Description | Evidence | Production impact | Required action | Owner decision? | Blocks deployment? | Safe to fix before deploying? |
|---|---|---|---|---|---|---|---|---|---|
| R1 | **CRITICAL** | VCP | Production frontend built without `VITE_API_BASE_URL` | Live bundle variables; headless Chrome page error; empty `#root` | Site is a blank page for every visitor | Set `VITE_API_BASE_URL` (Production scope) to the final backend origin, then redeploy the frontend | Yes (which URL and domain) | Yes | Yes. Only useful once R2 is fixed. |
| R2 | **CRITICAL** | VCP (failure) / ME (cause) | The production backend address returns `500 FUNCTION_INVOCATION_FAILED` on every path, including the static `/` | `curl` results in §5 | No API in production | Read the Vercel function logs for the production deployment and fix the configuration. Likely candidates in §5. | Yes (access, values) | Yes | Yes |
| R3 | HIGH | VCP | No SPA fallback on Vercel | `/conversations` gives 404; no frontend `vercel.json` | Every reload or shared link outside `/` breaks | Add a rewrite to `/index.html` (a frontend code change in its own step) | No (approval to change code) | Yes, for a usable app | Yes |
| R4 | HIGH | VCP (frontend) / ME (backend) | No custom domain; Step 8.2 §1 requires `app.<domain>` and `api.<domain>` for the `SameSite=Strict` refresh cookie | `VITE_VERCEL_PROJECT_PRODUCTION_URL = dsh-ai-brain-frontend.vercel.app` | Sessions end when the 15-minute access token expires | Choose a domain and attach it to both projects | **Yes** | Yes | Yes |
| R5 | HIGH | ME | Neon migration level unknown; `754eaef` already needs 0012 | §7 | If it is not at 0012, every message send returns 500 | Run the §7 checks; apply migrations only with approval | Yes | Yes, until confirmed | Yes (read-only checks) |
| R6 | HIGH | VCP (code) / masked | Version mismatch: live `754eaef` lacks capabilities and latest turn | §6 matrix | Permanent notice plus an alert on every conversation (once R1 and R2 are fixed) | Push backend `main` after approval and after R2 and R5 | **Yes** | Yes, for full compatibility | Yes |
| R7 | MEDIUM | ME | `CRON_SECRET` unknown | §9 | Unset: retention purge never runs. Too short: startup fails. | Confirm in Vercel; check the Cron Jobs page after 03:30 UTC | Yes | No (assistant disabled) | Yes |
| R8 | MEDIUM | ME | `CONVERSATION_ASSISTANT_ENABLED` value in production unknown; not enforced | §8 | If true, fixed-text replies would run in production | Confirm it is false or unset | Yes | No (the default is false) | Yes |
| R9 | MEDIUM | ME | Client IP behind Vercel unknown | `app/core/client.py` | Per-IP login limit and audit IPs could be wrong | Step 8.2 §6 check after R2 | No | No | — |
| R10 | MEDIUM | ME | Pooler settings: `DATABASE_PGBOUNCER_COMPATIBLE`, role `statement_timeout` | §7, §8 | Prepared-statement errors or unbounded queries on the server | Confirm the setting and the role configuration | No | Possibly | Yes |
| R11 | LOW | PR | `.python-version` = 3.15; Vercel runtime support unverified | Repository | Could add to R2 | Check the build logs | No | No | Yes |
| R12 | LOW | VCP | Live retry route answers 409 before checking ownership | §6 | Reveals whether a turn id exists | Fixed by pushing `d4ac0f4` | (R6) | No | Yes |
| R13 | LOW | PR | No `.vercelignore` in the backend | Repository | Larger uploads; tests and docs in the build | Optional | No | No | Yes |
| R14 | INFO | VCP | Feature-branch pushes create backend deployments (presumably previews, protected by Vercel Authentication) | Commit statuses for `754eaef`, `4ef49c2`, `d4ac0f4` | They use Preview-scoped settings, which are UNKNOWN | Be aware: pushing any branch builds | No | No | — |
| R15 | INFO | VCP | Frontend bundle exposes `VITE_VERCEL_*` git metadata (author, commit message) | Bundle | Public commit messages | Optional: turn off automatic system-variable exposure, or accept | No | No | — |
| R16 | INFO | KL | Expired conversation not tested live; cancellation during an active reply not verified live; no metrics or alerts; assistant and LLM out of scope | F3 report, closure audit | None while the assistant is disabled | Track | No | No | — |

**Earlier deployments:** every frontend commit this phase reached Vercel. They were probably all affected by R1, but that is NOT VERIFIED.

---

## 11. Deployment decision

### Decision 1 – Frontend: DEPLOYED BUT BACKEND INCOMPATIBLE

- `2fb3d8c` is in production, VERIFIED (`VERCEL_ENV=production`, commit SHA in the bundle).
- Against the live backend it is also incompatible by contract (§6).
- But the deployment fails before any backend matters: `VITE_API_BASE_URL` is missing (R1), and deep links return 404 (R3).
- It is deployed, not working, and not verified as usable.

### Decision 2 – Backend: NOT READY

- The code at `d4ac0f4` is tested: full suite 2642 passed, F2 and F3 integration passed.
- The production environment is not ready:
  - the current production function does not start (R2), cause UNKNOWN;
  - the migration level is UNKNOWN (R5);
  - `CRON_SECRET` and the assistant setting are UNKNOWN;
  - there is no custom domain (R4).
- Pushing `main` changes no settings or migrations, so it would deploy into the same failing environment.

### Decision 3 – Combined production compatibility: INCOMPATIBLE

All VERIFIED:
- the frontend makes no API calls;
- the backend answers 500;
- and once both run, live `754eaef` still lacks two routes the frontend calls.

It becomes compatible once R1, R2, R5 and R6 are resolved, plus R3 and R4 for a usable product.

---

## 12. Recommended deployment sequence (not executed)

Each step needs the access named, and steps 7–8 need your explicit approval.

1. **Backup:** in Neon, confirm the point-in-time restore window and note the production branch. Take a branch snapshot before any migration. (Neon console)
2. **Migration level:** run the read-only queries in §7. If below 0012, plan `alembic upgrade head` against the **direct** endpoint, with approval, after step 1.
3. **Environment:** in Vercel's backend project, Production scope, confirm the names in §8 exist. Then confirm:
   - `DATABASE_URL` uses `postgresql+asyncpg://` and the pooled endpoint;
   - `DATABASE_PGBOUNCER_COMPATIBLE=true`;
   - `QDRANT_ENABLED=false`, `UPLOADS_ENABLED=false`, `COOKIE_SECURE=true`;
   - `CORS_ORIGINS` holds the final frontend origin;
   - `CRON_SECRET` is 32+ characters;
   - `CONVERSATION_ASSISTANT_ENABLED` is false or unset.
4. **Find the startup failure (R2):** read the function logs of the current production deployment, fix the cause, and redeploy `754eaef` from the dashboard. `/api/v1/health` and `/api/v1/health/readiness` must answer 200 before going further. This confirms the platform without changing code.
5. **Deployment trigger:** in Vercel → backend project → Settings → Git, confirm the production branch is `main`, and note the current production deployment id, for rollback.
6. **Review the two backend commits** (`4ef49c2`, `d4ac0f4`): additive only, no settings or migration changes (§2).
7. **Rollback:** confirm "Instant Rollback / Promote" is available for the deployment noted in step 5. A database rollback is not needed for these commits.
8. **Owner approval:** explicit written approval to push backend `main` (= production deploy).
9. **Push backend `main`** (`754eaef` → `d4ac0f4`), only after step 8.
10. **Verify the backend deployment:** a new production deployment for `d4ac0f4` with status "completed".
11. **API health:** `/api/v1/health` 200; `/api/v1/health/readiness` 200 with PostgreSQL up and Qdrant `disabled`; an unauthenticated `GET /api/v1/conversations/capabilities` returns 401, not 422.
12. **Frontend:**
    - set the domain (R4);
    - set `VITE_API_BASE_URL` (R1);
    - add the SPA rewrite in a separate approved code step (R3);
    - redeploy;
    - confirm the page renders and its requests go only to the API origin.
13. **Smoke tests**, with a test account and Step 8.2 §6:
    - sign in;
    - refresh after 15 minutes;
    - create a conversation, send a message (stored; no reply), reload, open a deep link;
    - cron refused without the secret;
    - no CORS errors;
    - client IP check.
14. **Assistant stays disabled:** capabilities returns `assistant_replies: false`, and sent messages return `turn: null`.

---

## 13. Owner decisions required

1. **Access:** grant someone read access to Vercel (both projects: settings, environment names, logs, domains, cron) and Neon (read-only SQL), or run the checks in §7 and §12 steps 3–5 yourself.
2. **Domain:** choose the production domain (`app.<domain>` / `api.<domain>`) (R4).
3. **Backend startup fix:** approve whatever configuration change the R2 logs call for.
4. **Migrations:** approve `alembic upgrade head` on Neon if the level is below 0012, after a backup.
5. **Push backend `main`:** a production deploy of `4ef49c2` and `d4ac0f4` (R6).
6. **Frontend:** approve setting `VITE_API_BASE_URL` and redeploying (R1), and a code step for the SPA rewrite (R3).
7. **Optional:** turn off automatic exposure of Vercel system variables in the frontend build (R15); make production refuse `CONVERSATION_ASSISTANT_ENABLED=true` (Step 8.1 recommendation).

---

## Audit conduct

**Nothing was changed:**
- no code, configuration, database, migration or environment changes;
- no commits, pushes, deployments, redeploys or service restarts;
- no Neon connection and no Vercel login.

**Network activity, all read-only and unauthenticated:**
- `git ls-remote`;
- GitHub's public commit-status API;
- GET requests to the public production domains and to the protected generated addresses, which answered with redirects;
- one headless Chrome page load of the public frontend.

No secret, token or connection string was read or printed. This report is the only new file.
