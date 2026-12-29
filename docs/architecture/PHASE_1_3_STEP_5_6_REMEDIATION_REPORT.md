# Phase 1.3 Step 5.6 — Post-Integration Findings Remediation: Report

Date: 2026-12-29. Follows `PHASE_1_3_STEP_5_6_REMEDIATION_AUDIT.md` (Phase A).
Source of the findings: `PHASE_1_3_STEP_5_5_REAL_BACKEND_INTEGRATION_REPORT.md`, issues 2–4.

**Brief status:** the brief arrived in two messages, and both were cut off.
- The second message ends inside Phase C ("Request capabilities again using the existing…").
- Phase C was done as far as it was specified. The rest of it follows the audit's plan.
- No text from Phase D onward was received. The docs fix follows the audit's plan, and this report takes the place of whatever reporting Phase D asked for.

Nothing is committed or pushed.

## 1. Summary

| # | Finding | Repository | Result |
| --- | --- | --- | --- |
| 1 | Retry answered 409 `assistant_disabled` before checking ownership | Backend worktree | Fixed. Ownership-filtered lookup first, then 409. |
| 2 | Stale "messaging is available" notice after a 403 | Frontend | Fixed. A 403 on a send or turn action asks the backend again; a 401 or 403 refresh drops the old answer. |
| 3 | `ruff format --check` flagged four Markdown docs | Backend worktree | Fixed. One was fixed by hand; three were reviewed, then formatted. |

The backend assistant stays disabled. There are no migrations, no settings changes, no new dependencies and no LLM functionality.
No existing test assertion was changed.

## 2. Repositories and state

| Repository | Branch | Base | Changes |
| --- | --- | --- | --- |
| Frontend `DSH-AI-BRAIN-FRONTEND` | `main` | `d52697a` | 6 files modified, 2 docs added (the audit and this report), uncommitted |
| Backend worktree `DSH-AI-BRAIN-BACKEND-phase0` | `phase-1.2-conversation-intelligence` | `4ef49c2` | 7 files modified, uncommitted |
| Backend main checkout `DSH-AI-BRAIN-BACKEND` | `main` | `754eaef` | not touched |

- **Databases:** backend tests ran on the local `dsh_ai_brain_test` only. No development database, Neon database or production system was accessed.
- **Servers:** no servers were started. The servers already running on ports 8000 and 5173 were not used.

## 3. Fix 1: retry ownership check (backend)

**Change.** In `app/modules/conversation/turns.py`, `retry_turn()`:

```python
if not settings.CONVERSATION_ASSISTANT_ENABLED:
    await turn_service.get_turn(session, actor, conversation_id, turn_id)  # 404 unless visible; no locks
    raise AssistantDisabledError()
```

- `turn_service.get_turn` is the lookup `GET …/turns/{turn_id}` already uses.
  - It filters with `service.visible_to(actor)`: owner only, conversation not expired.
  - It takes no locks and writes nothing.
  - It raises 404 for anything the caller cannot see.
- The `assistant_disabled` answer, the enabled path, permission handling and every other route are unchanged.
- The docstring now states this order.
- **API contract.** One sentence was added to the Retry bullet in `docs/CONVERSATION_API_CONTRACT.md`:

  > Permission and ownership are checked first, so a turn the caller cannot see (another user's, an expired conversation, no such turn) is 404 as on the other turn routes.

**Behaviour while disabled.**

| Caller and target | Before | After |
| --- | --- | --- |
| Owner, own failed turn | 409 `assistant_disabled` | 409 `assistant_disabled` (unchanged) |
| Another user's turn | 409 | 404 `not_found` |
| super_admin, another user's turn | 409 | 404 (no admin bypass) |
| Unknown conversation or unknown turn | 409 | 404 |
| Turn id under a different conversation of the owner | 409 | 404 |
| Expired conversation | 409 | 404 |
| No `conversations.use` permission (coach) | 403 | 403 (unchanged, checked first) |

**Tests** were added to `tests/integration/test_conversation_turn_api.py`; the existing tests are unchanged.

- `test_disabled_retry_checks_ownership_before_answering_assistant_disabled`
  - Covers another user, super_admin, an unknown conversation, an unknown turn and the wrong conversation: all 404.
  - Then the owner gets 409.
- `test_disabled_retry_in_an_expired_conversation_is_not_found`
- `test_disabled_retry_without_the_permission_is_forbidden_first`: coach → 403.
- `test_other_turn_routes_still_hide_another_users_turn`: GET turn, cancel and latest stay 404 for another user.

Every 404 case uses one shared helper, `_not_found_and_untouched`, which checks that:
- the error is the generic `not_found`, with no details;
- the response mentions neither the turn id nor the assistant;
- the turn row is unchanged (`failed`, attempt 1, `processing_error`, no worker, no lease);
- the audit event count is unchanged.

The existing `test_disabled_refuses_a_retry_and_leaves_the_turn_untouched` still passes as before.

**Mutation check.** With the new `get_turn` line removed, the two ownership tests fail. With it restored, all 29 tests in the file pass.

## 4. Fix 2: stale capabilities notice after a 403 (frontend)

**Design.** The frontend does not decide access itself. On a 403 from the backend, it asks the backend for capabilities again and shows that answer.

| File | Change |
| --- | --- |
| `hooks/useCapabilities.ts` | A refresh that fails with 401 or 403 (`classifyError` → `session` or `forbidden`) drops the known answer. Availability becomes `unknown`, which is never shown as available. A network, 5xx or invalid-response failure keeps the known answer, as before. |
| `hooks/useMessageSender.ts` | New optional `onForbidden()`, called when a send fails with 403 (beside the existing `onGone` for 404). |
| `hooks/useTurns.ts` | New optional `onForbidden()`, called when a turn read ("Check again"), retry or cancel fails with 403. `load` and `restore` are unchanged, because a 403 when opening the conversation already replaces the screen. |
| `pages/ConversationDetailPage.tsx` | `handleForbidden` records that a 403 was seen and calls `refreshCapabilities()`. It is passed to both hooks. |
| `components/CapabilitiesNotice.tsx` | New prop `alreadyAnnounced`. When the forbidden state is reached after a send or action 403, the notice uses `role="status"` instead of `role="alert"`. The failed action already carries the alert, so the same refusal is not announced twice. The initial 403 on first load is unchanged (`role="alert"`, with Try again). |

**Result in the Step 5.5 scenario** (`conversations.use` removed mid-session):
- The send shows "Not sent. Your account cannot use conversations." as before.
- The frontend asks for capabilities again, and the backend answers 403.
- The "Conversation messaging is available…" note disappears. The notice shows the access-denied text as a status, not as a second alert.

If the backend still answers capabilities (access restored, or the 403 was about something else), the note stays: the backend decides.

**Tests.** All new tests are in `pages/ConversationCapabilities.test.tsx`. No existing assertion was changed.

New describe block, "after a 403 on a send or reply action":
- A send 403, then a refresh that answers 403:
  - capabilities are requested a second time;
  - the note disappears;
  - there is exactly one alert;
  - the access-denied text appears as a status;
  - the typed message is kept.
- A send 403, then a refresh that answers 200: the note stays.
- A send that fails with 500: no refresh.
- A Retry 403 triggers one refresh, with one alert.
- A "Check again" 403 triggers a refresh, and the note goes away.

`useCapabilities` `it.each`:
- a refresh failing with 403 or 401 leaves availability `unknown`, with `capabilities: null`, the error kept and the fallback limit;
- a refresh failing from the network or with a 500 keeps `unavailable`, with no error.

The existing "exactly one alert" assertion in `ConversationChat.test.tsx` ("shows access denied when the backend refuses the user (403)") still passes unchanged.

**Mutation checks.**

| Disabled code | Tests failing |
| --- | --- |
| The 401/403 drop in `useCapabilities` | 3 |
| The `refreshCapabilities()` call in `handleForbidden` | 4 |

All pass again after the code was restored.

**Security.**
- The frontend still only displays backend answers. No action is hidden or allowed locally, and every request is still authorized by the backend.
- No raw backend error text is shown; the tests use a secret-looking backend message to check this.
- No conversation content is logged.

## 5. Fix 3: Markdown formatting (backend docs)

Ruff formats Python code blocks inside Markdown. All edits are inside fenced `python` blocks; no prose was changed.

| File | Change |
| --- | --- |
| `docs/architecture/PHASE_1_2_CONVERSATION_API_ENHANCEMENTS_REPORT.md` | **Fixed by hand.** The fragment `expose_headers=[…],` would have been rewritten by ruff as a tuple assignment, which would misdescribe the code. It now shows the complete `app.add_middleware(CORSMiddleware, …)` call exactly as in `app/main.py`, which ruff accepts unchanged. |
| `docs/LOCAL_BENCHMARK_ADMIN_BOOTSTRAP_PLAN.md` | Reviewed, then `ruff format`. Blank lines around definitions, comment spacing, two long lines wrapped, one-line `if x: y` split into two lines. |
| `docs/STAGE_3_8_6_BENCHMARK_LAUNCHER.md` | Reviewed block by block, then `ruff format`. Long calls and literals wrapped one item per line, `a; b` statements split into two lines, comment spacing. No string, value or condition changed. Two trailing comments (`# Everyone: read`, `# BUILTIN\Users: read`) now follow the closing parenthesis of the wrapped call they describe. |
| `docs/architecture/CONVERSATION_MESSAGE_STATUS_MIGRATION_DESIGN.md` | Reviewed, then `ruff format`. Enum comment alignment, one `CheckConstraint` wrapped. |

Three of these docs are from your commit `f34e9d5`; the edits to them are formatting only.

**Line endings.** The repository stores LF and `core.autocrlf=true`, so the stored line endings are unchanged.

## 6. Verification

| Check | Result |
| --- | --- |
| Backend `tests/integration/test_conversation_turn_api.py` | 29 passed |
| Backend full suite (`dsh_ai_brain_test`) | 2642 passed, 3 skipped (Step 5.5: 2638 + the 4 new tests) |
| Backend `ruff format --check .` | 377 files already formatted; none to reformat |
| Backend `ruff check .` | All checks passed |
| Frontend full suite (`vitest run`) | 24 files, 348 tests passed |
| Frontend `tsc -b` | clean |
| Frontend `oxlint` | 0 warnings, 0 errors |
| Frontend `npm run build` | built |

## 7. Not done, and why

- **Phase C wording after the cut-off, and Phase D onward:** not received. Where the brief stopped, the audit's plan was followed. Anything else those phases ask for still needs to be done.
- **Browser re-run against a real backend:** not repeated. The Step 5.5 integration database was dropped on request, and creating a new one was not part of this brief. The fix is covered by the tests above and the mutation checks.
- **Commit and push:** not done, per the brief.
