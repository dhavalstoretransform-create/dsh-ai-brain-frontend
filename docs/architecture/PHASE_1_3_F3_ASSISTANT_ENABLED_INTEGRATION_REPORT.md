# Phase 1.3 F3: Assistant-Enabled Local Integration Report

Step 5.10 closes audit finding F3 from Step 5.7. The frontend had never been tested end to end against a backend running with `CONVERSATION_ASSISTANT_ENABLED=true`. This report records that test.

The backend ran in one isolated local process. That process used its own new database, its own port and its own environment, built from scratch. No shared environment had the assistant switched on. The normal setting stays `CONVERSATION_ASSISTANT_ENABLED=false`.

Nothing in this step was committed, pushed or deployed, and no production code was changed.

---

## 1. Environment

### Code under test

| Component | Version | State |
|---|---|---|
| Backend | `d4ac0f4`. Run from the worktree `DSH-AI-BRAIN-BACKEND-phase0` (branch `phase-1.2-conversation-intelligence`). The main checkout's `venv` supplied the interpreter. | Clean; no `.env` in the worktree |
| Backend main checkout | `d4ac0f4`, local fast-forward from Step 5.9 | Not pushed (`origin/main` is still `754eaef`); not used to serve |
| Frontend | `b402b18` (`main`, matches `origin/main`) | Clean |

### Isolated stack

| Part | Value |
|---|---|
| Database | `dsh_ai_brain_f3_integration` on the local Docker Postgres (127.0.0.1:5433). Created for this step and owned by a dedicated role `dsh_f3_integration` (no superuser, no create-database, no create-role, no inherit). |
| Schema | Alembic 0001 → 0012 (`0012_conversation_turns`): 3 conversation tables, the turn guard trigger, 14 indexes, 51 constraints. |
| Seed state after migration | 5 agents, all inactive (seeded by migration 0004); 0 agent-access rules; 0 users. |
| Backend | `uvicorn app.main:app` on **127.0.0.1:8001**. |
| Backend environment | Built from scratch by the harness, not read from any `.env`: `APP_ENV=development`, `CONVERSATION_ASSISTANT_ENABLED=true`, `QDRANT_ENABLED=false`, `RETENTION_DAYS=30`, `USER_MESSAGES_PER_MINUTE=20`, CORS limited to `localhost:5174` / `127.0.0.1:5174`, a fresh `SECRET_KEY`. |
| Frontend | Production build in a scratch folder with `VITE_API_BASE_URL=http://127.0.0.1:8001`, served by `vite preview` on **127.0.0.1:5174**. The bundle contains no reference to port 8000. In the browser, every API request went to 127.0.0.1:8001. |
| Assistant behaviour | The backend's built-in fixed social replies (for example "Hello! What would you like to know?") and the fixed knowledge-unavailable fallback. The run had no LLM, no model provider, no retrieval and no agent. |

### Isolation guards

The harness refused to run unless all of these held:
- host 127.0.0.1 and port 5433;
- the exact database name and role;
- no setting value containing "neon";
- worktree and main checkout both at `d4ac0f4`;
- the worktree clean, with no `.env`.

Throughout, the run left these alone:
- the developer's backend `.env`, which points at Neon and was never read;
- the unrelated servers: backend on 8000 (PID 18380) and others, Vite on 5173 (PID 24080);
- the existing databases.

### Users

Four users, all created through supported paths:

| User | Role | How created | `conversations.use` |
|---|---|---|---|
| F3 super admin | super admin | the `scripts.create_super_admin` code path | yes |
| Member A | member | admin `POST /auth/register` | yes |
| Member B | member | admin `POST /auth/register` | yes |
| Coach | coach | admin `POST /auth/register` | no |

No user was inserted directly into the database. No agent mapping or permission was created or changed.

---

## 2. Test Results

| # | Scenario | Result | Notes |
|---|---|---|---|
| F1 | Capabilities | **PASS** | `assistant_replies: true` and `message_max_chars: 4000`, sent with `Cache-Control: no-store`. 401 without a token; 403 for the coach. The UI shows no "assistant unavailable" notice. |
| F2 | Successful message | **PASS** | 201. User message stored at sequence 1 with its client id. |
| F2 | Fixed assistant reply | **PASS** | Greeting → fixed social reply at sequence 2. A substantive question → fixed knowledge-unavailable reply. Both are rendered in order You / Assistant. |
| F2 | Completed turn | **PASS** | `completed`, attempt 1, linked to both messages. The response has no attempt token, worker or lease fields. |
| F3 | Persistence | **PASS** | Read-only DB check: sequences 1–4 alternate user/assistant; turns completed with timestamps, lease cleared, no error; conversation counters 4 / 5. |
| F4 | Reload | **PASS** | Reloading the page and switching conversations both restore the full history and replies, with no restore error. |
| F4 | Latest-turn restoration | **PASS** | The UI requests the latest turn on load. After a reload, a turn that was still processing is shown again under its message. |
| F5 | Multiple messages | **PASS** | 4 more messages, each with a completed turn. 6 user messages stored once each; 6 turns, all still completed; the latest turn answers the newest message. |
| F6 | Failed turn | **PASS** | `failed / worker_lost`, produced by crash simulation plus the existing recovery command (§3.3). The UI shows "The reply could not be prepared." with **Retry reply** and no invented reply. |
| F7 | Retry | **PASS** | The same turn completed on attempt 2 for the same user message; the reply sits right after it; no new user message. Retrying a completed turn → 409 `turn_state_changed`, turn unchanged. |
| F8 | Cancellation | **PASS** | A processing turn → `cancelled`, `finished_at` set, no reply stored. The UI says nothing will be added, and the conversation accepts messages afterwards. Cancelling a completed turn → 409 `turn_state_changed`. See the §3.3 note. |
| F9 | Processing conflict | **PASS** | Sending while a turn is processing → 409 `turn_in_progress`. The UI shows **Not sent**, keeps the text with **Edit**, stores nothing and shows no duplicate bubble. |
| F10 | Duplicate | **PASS** | Resending a client id → 409 `duplicate_message`, whose details name the stored message, reply and turn; exactly one stored copy. In the browser, a lost response showed **Not confirmed** (Send again, no Edit). **Send again** then reconciled to a single message and its live turn. |
| G | Cross-user access | **PASS** | Member B → 404 on all 8 routes for A's conversation. The UI shows "Conversation not found" and no content. |
| G | Super admin access to a member's conversation | **PASS** | 404 on all 8 routes. The UI shows "Conversation not found". |
| G | Coach (no `conversations.use`) | **PASS** | 403 on all 5 routes tried. The UI shows "Access denied" and no composer. |
| G | Validation / authentication | **PASS** | Invalid UUID → 422; unknown conversation → 404; invalid and expired tokens → 401. No intruding message stored. |
| G | Rate limit | **PASS** | 20 accepted, each with a reply, then 429 with `Retry-After: 60`, exposed through CORS. The refused message was not stored. |
| G | CORS | **PASS** | Frontend origin allowed; preflight from a foreign origin refused. |
| G | Logging | **PASS** | `f3_backend.log` contains none of: message texts, reply texts, test markers, `Bearer`, JWT-shaped strings, generated secrets. The 39 `conversation.turn` log lines carry only codes. |
| — | Expired conversation | **NOT TESTED** | Live testing would need a row edit or waiting out 30-day retention, and both were ruled out. Covered by backend integration tests only. |

**Totals:** 72/72 real HTTP checks passed, and 33/33 real browser checks passed.

### Regression suites (Phase H)

| Suite | Result |
|---|---|
| Frontend `vitest` (full) | 24 files, **391 passed** |
| Frontend conversation tests | **245 passed** |
| `tsc` | clean |
| oxlint | 0 warnings, 0 errors |
| Frontend production build | OK |
| Backend `ruff check` | passed |
| Backend `ruff format --check` | 377 files already formatted |
| Backend full `pytest` (local `dsh_ai_brain_test` only) | **2642 passed, 3 skipped** (11 min 32 s). Same as the Step 5.9 baseline. The 3 skips: one POSIX-only sandbox test, two model-download tests. |

---

## 3. Test Evidence

### 3.1 Kinds of evidence

| Kind | What it covers |
|---|---|
| **Real HTTP** | Python `httpx` against the isolated backend on 8001 (72 checks): F1, F2, F3, F5, F7/F8 rules for completed turns, F10, all of G. |
| **Real browser** | Playwright with Chrome against the isolated frontend on 5174, which talks to 8001 (33 checks): F1–F10 UI behaviour, crash scenarios, authorization screens, network target, console. Screenshots were kept as local evidence. |
| **Database, read-only** | SQL in `BEGIN READ ONLY` transactions. Used to confirm stored messages, sequences, turn status, attempts, leases and counters. Never used to change data. |
| **Mocked unit tests** | The frontend `vitest` suites (391), which mock HTTP. They are regression evidence only, not integration evidence, and are reported separately in §2. |
| **Not performed** | Expired conversation over real HTTP (see §2). |

### 3.2 State changes

Every state change happened through the public API, the UI or an existing backend command:
- `scripts.create_super_admin` code path;
- admin registration;
- `scripts.recover_conversation_turns`.

In particular:
- no database row was edited to manufacture a state;
- no production code was changed;
- no test-only switch was added.

### 3.3 Producing processing and failed turns without code or row changes

In enabled mode, the backend accepts a turn and completes it within the same request. A turn therefore cannot normally be seen in `processing`. F6, F8, F9 and the browser part of F10 need one. To create one, the test simulated a real backend crash, using only database locks and the termination of the F3 process:

1. A separate connection to the isolated database took a lock on the target conversation row.
2. The browser sent a message. The backend's accept step queued behind the lock. The controller then released the lock and immediately took it again, so accept committed the user message and a `processing` turn with a live lease, while completion was left waiting on the lock.
3. The controller killed **only the isolated F3 backend process tree**, then restarted it with the same isolated environment. Before killing, it checked that the listener was `--host 127.0.0.1 --port 8001` under the F3 harness.
4. The result was a real `processing` turn with a live lease (85 s remaining in the second run), and a browser whose response was lost. That is what a production crash looks like.

From there:
- **F10 / F9 / F8** ran against the live `processing` turn.
- **F6:** after the lease expired, the existing `scripts.recover_conversation_turns` found 1 candidate in its dry run. With `--execute` it marked the turn `failed / worker_lost` (retryable).
- **F7:** the retry ran from the UI.

**Note on F8:** cancellation was tested while the backend process that owned the turn was already dead. It shows that cancel changes the state, stores no reply and is reflected in the UI. It does not show cancel interrupting an in-flight reply. That race cannot happen with today's same-request fixed replies.

**Note on an aborted first attempt:** the first browser run stopped before any crash, because the process guard refused to kill. The venv launcher adds an extra uvicorn parent process, so the guard was changed to walk up the parent processes. That attempt only completed one normal send, and the later checks used new conversations.

---

## 4. Defects

**No defects were found** in the backend or the frontend in enabled mode.

Observations, none of which needs a change now:

| # | Observation | Severity | Comment |
|---|---|---|---|
| O1 | A message the browser has not yet sent, or whose send failed with "Not sent", is lost if the page is reloaded. | Low, by design | Stored messages and turns are restored correctly from the server. Unsent drafts are deliberately not persisted locally. |
| O2 | The browser console logs failed requests (5 during the run) for the expected 404/403/409 responses. | Informational | The browser does this itself; the app shows no raw error text. |
| O3 | Expired-conversation behaviour was not tested against a live backend. | Coverage gap | Covered by backend integration tests. A live test would need a supported way to age a conversation. |
| O4 | `test_retrieval_search_api.py::test_a_rule_expiring_while_searching_is_honoured` failed once in Step 5.9 because of a 300 ms timing window. | Low, pre-existing | Not related to conversations. It did not recur in this run's full suite. |

---

## 5. Cleanup

| Item | Result |
|---|---|
| Isolated backend (8001) | Stopped. Only the F3 process tree (`f3.py serve` → uvicorn) was killed, after the same guard check. Port 8001 is free. |
| Isolated frontend preview (5174) | Stopped. Port 5174 is free. |
| Database `dsh_ai_brain_f3_integration` | Dropped after confirming 0 open connections. |
| Role `dsh_f3_integration` | Dropped (0 remaining). |
| Generated credentials | The secrets file (database password, user passwords, `SECRET_KEY`) was deleted. No `.env` file was created anywhere. |
| Scratch frontend build | Deleted. |
| Unrelated servers | Untouched: 8000 still PID 18380, 5173 still PID 24080. No requests were sent to them. |
| Existing databases | Before/after snapshot: database list identical; role count 17 → 17; `dsh_ai_brain` still at `0009_agent_authorization` with 0 writes. `dsh_ai_brain_test` changed only because the backend regression suite ran on it, as intended. |
| Developer `.env` | Never modified. It contains no `CONVERSATION_ASSISTANT_ENABLED=true` line. |
| Repositories | Frontend, backend main checkout and backend worktree are clean. Backend main is still unpushed (ahead 2), as Step 5.9 left it. |
| Neon / production / Vercel | Not accessed; nothing deployed. |
| Test scripts and evidence | Kept in the local scratch folder for now, as the brief requires, until this report exists. They contain no secrets. |

---

## 6. Final Assessment

**Integration successful, with known limitations.**

With the assistant enabled, the frontend and backend work together correctly:
- Messages are accepted and answered with the backend's fixed replies.
- They persist and are restored after reloads and conversation switches.
- Every turn state is shown accurately and offers the right action: completed; processing (Check again / Cancel reply); failed (Retry reply); cancelled.
- Lost responses are shown honestly as **Not confirmed** and reconcile through the duplicate check.
- Conflicts are refused without storing anything.
- Authorization holds on the server: other members and super admins get 404, and users without `conversations.use` get 403. The frontend only reflects those answers.

Known limitations:
1. Expired conversations were not tested against a live backend (§2, O3).
2. Processing and failed turns came from a simulated crash and the recovery command, not from a slow or faulty reply generator, because none exists yet. Cancel was therefore exercised only after the owning process had died (§3.3).
3. The replies are fixed text only. This step does not cover LLM, retrieval or agent behaviour, none of which exists or was enabled.

F3 can be closed. The settings for shared and deployed environments are unchanged (`CONVERSATION_ASSISTANT_ENABLED=false`). Turning the assistant on anywhere shared remains a separate, explicit decision.
