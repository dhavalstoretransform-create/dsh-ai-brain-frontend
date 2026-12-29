# Phase 1.3 Step 5.6 — Post-Integration Findings Remediation: Audit (Phase A)

Date: 2026-12-29. Read-only audit. No source file, test, database or configuration was changed.
Source of the findings: `PHASE_1_3_STEP_5_5_REAL_BACKEND_INTEGRATION_REPORT.md`, issues 2–4.

**Brief status:** the Step 5.6 brief received is cut off partway through Phase B ("…before
checking"). This audit covers Phase A only. Phases B onward wait for the rest of the brief.

## 1. Repositories

| Repository | Branch | HEAD | Working tree |
| --- | --- | --- | --- |
| Frontend `DSH-AI-BRAIN-FRONTEND` | `main` | `d52697a` (Step 5.5 docs), equal to `origin/main` | clean |
| Backend worktree `DSH-AI-BRAIN-BACKEND-phase0` | `phase-1.2-conversation-intelligence` | `4ef49c2`, equal to the remote branch | clean |
| Backend main checkout `DSH-AI-BRAIN-BACKEND` | `main` | `754eaef`, equal to `origin/main` | clean (not to be touched) |

**Commit labels in the brief.** The brief names `d52697a` as the expected *backend* commit and
`8749a64` as the expected *frontend* commit.
- `d52697a` is the current **frontend** HEAD (Step 5.5 docs). It does not exist in the backend.
- `8749a64` is the frontend commit before that (Step 5.4).
- The backend is at `4ef49c2`, the same as during Step 5.5.

This is a labelling mismatch, not a change to the code under review.

## 2. Findings, confirmed against the code

### Finding 1 — Backend retry ownership-check ordering (Step 5.5 issue 2)

**Confirmed.** In `app/modules/conversation/turns.py`, `retry_turn()` (line 359):

```python
if not settings.CONVERSATION_ASSISTANT_ENABLED:
    raise AssistantDisabledError()          # before any lookup
retried = await turn_service.retry_turn(...)  # visibility checked only in here
```

- With the assistant disabled, `POST /conversations/{id}/turns/{turn_id}/retry` answers 409 `assistant_disabled` for **any** ids: another user's conversation, an unknown conversation, or an unknown turn.
- Every other turn route answers 404 in those cases:
  - `read_turn` → `turn_service.get_turn`;
  - `cancel_turn` → `turn_service.cancel_turn`;
  - `read_latest_turn` → `turn_service.latest_turn`.

  All three filter with `service.visible_to(actor)`.
- **Impact.** No data disclosure (the answer is identical for every id), and no write happens. It is an inconsistency in the ownership-first rule, and it lets a caller learn the assistant setting without owning anything. The setting is also public through `/capabilities` to any `conversations.use` holder.
- **Permission** is still enforced first: a coach gets 403 (`ConversationUser` dependency, verified in Step 5.5).

Relevant tests (`tests/integration/test_conversation_turn_api.py`):
- `test_disabled_refuses_a_retry_and_leaves_the_turn_untouched` (line 238): the owner's own failed turn → 409 `assistant_disabled`, row and audit count unchanged. This must keep passing as is.
- `test_retry_refusals` (532) and `test_a_retry_of_an_earlier_turn_or_in_an_expired_conversation_is_refused` (560): enabled-mode refusals.
- No test covers another user, an unknown turn, or an expired conversation **while disabled**.

**Proposed implementation.**
1. In `turns.retry_turn`, when disabled, first call `await turn_service.get_turn(session, actor, conversation_id, turn_id)`. This is the same read-only, visibility-filtered lookup `GET …/turns/{turn_id}` uses: no locks, no writes. It raises 404 `TURN_NOT_FOUND` for anything the caller cannot see.
2. Only then raise `AssistantDisabledError`.
3. The enabled path is unchanged.

Docstring and `docs/CONVERSATION_API_CONTRACT.md` ("Retry") get one sentence each on the order.

New tests (disabled mode):
- another user's turn → 404;
- unknown turn → 404;
- unknown conversation → 404;
- expired conversation → 404;
- in every case the turn row and the audit count are unchanged.

**Frontend effect.** A 404 on retry already routes to `onGone` (the conversation is reloaded).
The frontend offers Retry only for turns it has read, so in practice only the owner's own turn
reaches this path, and that path still gets 409.

### Finding 2 — Stale assistant-availability notice after a 403 (Step 5.5 issue 4)

**Confirmed** (also seen in the Step 5.5 browser run, screenshot `j5-403.png`).

- `useCapabilities` holds one answer for the conversations area. On a failed refresh it keeps the known answer (`error: previous.capabilities ? null : error`), whatever the failure.
- Nothing refreshes capabilities after a 403 on a conversation request. `ConversationDetailPage.handleStored` refreshes only when a *send result* contradicts capabilities.
- Result: after the backend removes `conversations.use` mid-session, the send shows "Not sent. Your account cannot use conversations." while the notice above still reads "Conversation messaging is available, but assistant replies are currently unavailable."

Relevant files:
- `src/features/conversations/hooks/useCapabilities.ts` (failure handling in `load`)
- `src/features/conversations/components/CapabilitiesNotice.tsx`
- `src/features/conversations/hooks/useMessageSender.ts`: the catch path. It has `onGone` (404) and `onTurnInProgress` but no callback for 403.
- `src/features/conversations/hooks/useTurns.ts`: `settleFailure` and `read`. A 403 on retry, cancel or read is shown as an action error only.
- `src/features/conversations/pages/ConversationDetailPage.tsx`: wiring.

Relevant tests:
- `ConversationChat.test.tsx` "shows access denied when the backend refuses the user (403)" (line 484) uses `findByRole('alert')`, which requires **exactly one** alert.
- `ConversationCapabilities.test.tsx` "explains access denied (403) in its own words": an initial 403 shows an alert with Try again.
- `ConversationsPage.test.tsx` "explains a 403 without offering a retry": a 403 on opening the conversation replaces the screen.

**Proposed implementation** (no new state system, no new dependency):
1. `useCapabilities`: when a refresh fails with **401 or 403**, drop the known answer. Permission-type failures mean it no longer applies to this user. Other failures (network, 5xx, invalid) keep it, as now. The availability then becomes `unknown`, which is never shown as available.
2. `useMessageSender`: a new optional `onForbidden()`, called when a send fails with 403 (beside the existing `onGone` for 404). `useTurns` reports a 403 from read, retry or cancel through a similar optional callback.
3. `ConversationDetailPage`: on either callback, call `capabilities.refresh()`. The backend's answer (403 for a demoted user; 200 if access was restored) decides what the notice shows. Nothing is decided locally.
4. `CapabilitiesNotice`: no change to the initial-403 rendering. **Risk to avoid:** in the send-403 flow the message already carries the alert. A second `role="alert"` would duplicate the announcement and break the existing exactly-one-alert assertion. The forbidden state reached through this path should therefore not add a second alert (for example, a `role="note"`), without changing any existing assertion. To be settled in Phase C under the full brief's wording.

New tests:
- a send 403 triggers one capabilities refresh;
- the "messaging is available" notice disappears and is not replaced by a claim of availability;
- a refresh that answers 200 restores the notice;
- 401 and 403 refresh failures drop the cached answer;
- 5xx and network failures keep it;
- a turn-action 403 behaves the same way.

### Finding 3 — Markdown formatting in four backend docs (Step 5.5 issue 3)

**Confirmed.** `ruff format --check .` (ruff 0.17.8) flags exactly four files, all Markdown. Ruff
formats **Python code blocks inside Markdown**. All `.py` files are formatted.

| File | Last commit | `ruff format --diff` |
| --- | --- | --- |
| `docs/LOCAL_BENCHMARK_ADMIN_BOOTSTRAP_PLAN.md` | `f34e9d5` (2026-12-28) | +22 / −15: blank lines, comment spacing, wrapped long lines, one-line `if` split |
| `docs/STAGE_3_8_6_BENCHMARK_LAUNCHER.md` | `f34e9d5` (2026-12-28) | +187 / −54: the largest; needs a block-by-block review |
| `docs/architecture/CONVERSATION_MESSAGE_STATUS_MIGRATION_DESIGN.md` | `f34e9d5` (2026-12-28) | +12 / −10 |
| `docs/architecture/PHASE_1_2_CONVERSATION_API_ENHANCEMENTS_REPORT.md` | `4ef49c2` (my B5 report) | +1 / −1, **see below** |

**Material detail.** Ruff's proposed change to the B5 report **changes the snippet's meaning**:

```diff
-expose_headers=[REQUEST_ID_HEADER, "Retry-After"],
+expose_headers = ([REQUEST_ID_HEADER, "Retry-After"],)
```

The original is a keyword-argument fragment from the `CORSMiddleware` call. Ruff parses it as a
statement and turns it into an assignment of a **tuple**, which would misdescribe the code.
Running `ruff format` blindly is therefore not a safe fix for this file. Fix it by hand: show the
complete `app.add_middleware(CORSMiddleware, …, expose_headers=[…])` call, or mark the fragment
as non-Python, so the doc stays accurate and the check passes. The same risk must be checked in
every changed block of the other three files before accepting ruff's output.

**Proposed implementation.**
1. Run `ruff format` on the three plan/design docs only after reviewing each changed block, and confirm the code blocks still mean the same thing.
2. Fix the B5 report by hand as above.
3. Afterwards, `ruff format --check .` must report 0 files to reformat, and `ruff check .` must stay clean.
4. No prose changes. These are documentation-only edits, with no code or test impact.

## 3. Risks and dependencies

| Risk | Mitigation |
| --- | --- |
| Finding 1 changes an API answer (409 → 404 for ids the caller cannot see, while disabled) | Matches every other route. The owner's own turn still gets 409. The contract doc is updated. The frontend already handles 404 on retry. |
| Finding 1's extra lookup adds one read per disabled retry | A single indexed, visibility-filtered SELECT, as `GET …/turns/{id}` does; no locks |
| Finding 2 could double the 403 announcement or break the exactly-one-alert test | Avoid a second `role="alert"` in the send-403 flow (section 2, finding 2, step 4). Existing assertions are not changed. |
| Finding 2 must not make the frontend an authorization boundary | The frontend only refreshes and displays the backend's answer. It never hides actions on its own. |
| Finding 3: ruff can alter snippet meaning | Review every block; hand-fix the B5 report |
| Finding 3: three of the four docs are yours (`f34e9d5`) | Formatting-only edits inside code blocks; no prose changes |
| Backend changes land on `phase-1.2-conversation-intelligence` in the worktree | No migrations, no settings changes, no `main` changes. Tests run on `dsh_ai_brain_test` as before. |
| No commits or pushes | All changes stay uncommitted for review |

Dependencies: none beyond the existing toolchains (backend venv with pytest and ruff; frontend
vitest, tsc, oxlint and Vite). No database, migration or environment change is needed.

## 4. Conclusion

All three findings are confirmed as described in the Step 5.5 report. One detail is new: a
mechanical `ruff format` would corrupt the B5 report's snippet, so that file needs a manual fix.
This changes how finding 3 is fixed, not what it is. The brief's commit labels are swapped or
outdated, which doesn't affect the code under review. Implementation waits for the remainder of
the Step 5.6 brief.
