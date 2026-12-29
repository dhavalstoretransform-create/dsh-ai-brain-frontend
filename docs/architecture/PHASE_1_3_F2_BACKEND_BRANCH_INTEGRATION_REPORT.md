# Phase 1.3 F2 — Backend Conversation Feature Branch Integration Report

Date: 2026-12-29. Finding F2 of `PHASE_1_3_STEP_5_7_COMPLETE_INTEGRATION_AUDIT.md` (frontend Step 5.9).

## Summary

- Local backend `main` was fast-forwarded from `754eaef` to `d4ac0f4`. No merge commit, no reset, no rewrite.
- **`main` was not pushed.** The backend repository deploys automatically through Vercel: every pushed commit has a Vercel status "Deployment has completed", `754eaef` on `main` included. The brief also says "do not deploy", so you decided to stop before the push.
- `origin/main` is still `754eaef`, and nothing was deployed by this step.

## 1. Repository state before integration

| Item | Expected | Actual |
| --- | --- | --- |
| Main checkout `DSH-AI-BRAIN-BACKEND`, branch | `main` | `main` |
| Main HEAD | `754eaef` | `754eaef` |
| Main working tree | clean | clean |
| Feature worktree `DSH-AI-BRAIN-BACKEND-phase0`, branch | `phase-1.2-conversation-intelligence` | same |
| Feature HEAD | `d4ac0f4` | `d4ac0f4` |
| Feature working tree | clean | clean |
| `origin/main` (after `git fetch`) | `754eaef` | `754eaef` |
| `origin/phase-1.2-conversation-intelligence` | `d4ac0f4` | `d4ac0f4` |
| `main` (and `origin/main`) an ancestor of the feature branch | yes | yes |
| Commits on `main` not in the feature branch | none | none |
| Feature branch ahead of `main` | 2 | 2: `4ef49c2`, `d4ac0f4` |

No stop condition applied.

## 2. Commit review

The diff `754eaef..d4ac0f4` covers 12 files (+1514 / −261).
- It contains no migration (`alembic/` unchanged) and no model change.
- No deployment or configuration file changed: `vercel.json`, `.env.example`, `pyproject.toml`, `.python-version`, `app/core/config.py`, `cron.py` and the Docker files are all untouched.
- Every file is expected.

### `4ef49c2`: B1, B2, B3 and B5

| Part | Files | Verified |
| --- | --- | --- |
| B1 `Retry-After` in CORS | `app/main.py` | `expose_headers=[REQUEST_ID_HEADER, "Retry-After"]`. Origins, methods, request headers, credentials and `max_age` are unchanged. |
| B2 `GET /conversations/{id}/turns/latest` | `turn_service.py` (`latest_turn`, `LatestTurn`), `turns.py` (`read_latest_turn`), `schemas.py` (`LatestTurnResponse`), `conversations.py` | **Read-only:** one SELECT with no locks, no recovery and no audit event. **Ownership and expiry:** filtered by `service.visible_to(actor)`, so another user's, an expired or an unknown conversation gets 404. **Semantics:** the turn of the highest-numbered user message (by message sequence, not `created_at`); both fields null when there is no turn; the reply only for a completed turn. **Route order:** declared before `/turns/{turn_id}`, with a comment explaining why. **No migration.** |
| B3 `GET /conversations/capabilities` | `conversations.py`, `schemas.py` (`ConversationCapabilities`) | Authenticated, with the `ConversationUser` dependency (`require_permission(conversations.use)`). Returns `assistant_replies` (from `CONVERSATION_ASSISTANT_ENABLED`) and `message_max_chars` (from `CONVERSATION_MESSAGE_MAX_CHARS`). Sets `Cache-Control: no-store`. Declared before `/{conversation_id}`. |
| B5 contract and report | `docs/CONVERSATION_API_CONTRACT.md`, `docs/architecture/PHASE_1_2_CONVERSATION_API_ENHANCEMENTS_REPORT.md` | The endpoint table lists exactly the 11 implemented routes. Streaming, rename and the other items from the old draft are under "Not implemented". The `Location` header the contract mentions is set in `create_conversation`. Nothing unimplemented is claimed. |
| Tests | `tests/integration/test_conversation_api_enhancements.py` (23 tests) | — |

### `d4ac0f4`: retry ownership check (Step 5.6)

| File | Change |
| --- | --- |
| `app/modules/conversation/turns.py` | While disabled, `retry_turn` first runs `turn_service.get_turn` (read-only and ownership-filtered, the same lookup `GET …/turns/{id}` uses), then raises `AssistantDisabledError`. The owner still gets 409. Another user's turn, an expired conversation, an unknown conversation or turn, and a turn under a different conversation get 404, super_admin included. Permission is still checked first (403). |
| `tests/integration/test_conversation_turn_api.py` | +4 tests: ownership before 409 (another user, super_admin, unknown conversation, unknown turn, wrong conversation, then the owner); expired conversation; no permission → 403; other turn routes still 404. Every 404 case checks that the row and audit count are unchanged and that nothing leaks. |
| `docs/CONVERSATION_API_CONTRACT.md` | One sentence on the order |
| 4 Markdown docs | Formatting of Python code blocks only, for `ruff format --check` |

**No unexpected changes** in either commit.

## 3. Regression tests

All runs used the feature worktree at `d4ac0f4` against the local, isolated `dsh_ai_brain_test` database. The runner refuses any non-local host and any database name not ending in `_test`, and never reads `DATABASE_URL` from `.env`.

| Check | Result |
| --- | --- |
| `ruff check .` | All checks passed |
| `ruff format --check .` | 377 files already formatted |
| Full suite, run 1 | **2641 passed, 1 failed, 3 skipped** |
| Investigation | `test_retrieval_search_api.py::test_a_rule_expiring_while_searching_is_honoured`: 5 of 5 passes alone, 2 of 3 passes with the rest of its file |
| Full suite, run 2 (your choice: re-run before merging) | **2642 passed, 3 skipped**, no failures |

**The failure is an intermittent test, not a defect introduced here.**
- The test gives the access rule 300 ms to stay valid until the search starts. Under load, setup takes longer, the rule has already expired, and the backend correctly does not search. The test then sees 0 index searches instead of 1.
- The test file is unchanged since `180997c`, and retrieval code is identical on `main` and the feature branch, so the same intermittent failure already exists on `main`.
- It also passed in the Step 5.6 full run on this commit.

**Recommendation:** widen the test's window or make its clock deterministic, in a separate backend change.

## 4. Integration result

The fast-forward was done in the main checkout after re-checking that:
- the branch is `main`;
- the working tree is clean;
- `main` is an ancestor of the feature branch;
- the feature branch is still `d4ac0f4`.

The command was `git merge --ff-only phase-1.2-conversation-intelligence`.

| Item | Result |
| --- | --- |
| Fast-forward | Yes. New HEAD `d4ac0f4` with one parent; no merge commit |
| Local `main` HEAD | `d4ac0f4` (`754eaef` → `4ef49c2` → `d4ac0f4`) |
| Contains `4ef49c2` and `d4ac0f4` | yes |
| Earlier deployment commits kept | `588af2f` (Vercel support), `5588cf0` (`QDRANT_ENABLED`), `754eaef` (root address) are all ancestors; `vercel.json` and `cron.py` are present and unchanged |
| B1, B2, B3 and the retry fix present in the code | yes (`app/main.py`, `conversations.py` routes, `turns.py` line 380) |
| Migrations introduced | none |
| Main working tree | clean |
| `main` vs `origin/main` | **ahead 2, not pushed** |
| `origin/main` | `754eaef` (unchanged) |
| Feature branch | `d4ac0f4`, local and remote unchanged; feature worktree clean |
| Push | **Not done** (see below) |

**Why the push was not done.** This was your decision when asked.
- GitHub commit statuses show a Vercel deployment for every pushed commit, including `754eaef` on `main`.
- The backend deployment plan (`PHASE_1_2_STEP_8_2_VERCEL_DEPLOYMENT_PLAN.md`) says Vercel deploys production from `main`.
- A normal `git push origin main` would therefore very likely deploy these two commits to production. The brief forbids deploying and accessing production.
- When ready, push it with a normal (never forced) `git push origin main` from the main checkout. Then run the deployment plan's §6 checks. No migration is needed.

**Feature branch preview deployments.** The earlier pushes of `4ef49c2` and `d4ac0f4` to the feature branch (Step 5.6 and before) also created Vercel deployments, most likely previews. Which environment variables and database a preview uses is set in Vercel and could not be checked from here.

**Running servers in the main checkout.** Three `uvicorn --reload` processes, not started by me, were running from the main checkout. You approved letting them reload onto the new code. Port 8000 is now served by PID 18380, one of those already running. No request was sent to them.

## 5. Database safety

| Item | Status |
| --- | --- |
| Migrations | None created or applied. Alembic head unchanged (0012). |
| Development database `dsh_ai_brain` | Not accessed; unchanged |
| Test database `dsh_ai_brain_test` | Used only by the test runs, as designed |
| Neon | Not accessed by me. The running servers that reloaded use the main checkout's `.env` (Neon); no request was sent to them, and the new code needs no schema change. |
| Production | Not accessed; nothing pushed to `main`, so nothing deployed by this step |
| `CONVERSATION_ASSISTANT_ENABLED` | Not enabled |
| Frontend code | Not changed (this report is the only frontend file) |

## 6. Final assessment

**Integration successful with known limitations.**

- Local backend `main` holds the complete conversation API (B1–B3, B5 and the Step 5.6 fix) by fast-forward. All checks passed on the second full run.
- **Limitation 1:** `origin/main` is not updated. Pushing it deploys production and is left to you.
- **Limitation 2:** one known intermittent retrieval test, not related to this change, should be stabilised separately.

Until `main` is pushed, the deployed backend (`754eaef`) still lacks capabilities, latest turn, the CORS `Retry-After` header and the retry fix. The frontend against it behaves as described in Step 5.7 F2.
