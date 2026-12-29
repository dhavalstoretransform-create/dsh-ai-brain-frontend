# Phase 1.3 — Step 5.1: Backend turn lifecycle contract audit

Status: audit only. No frontend or backend source was changed, nothing was migrated, and the backend branch was not switched.

> **Update, 2026-12-29:** B1, B2, B3 and B5 have since been implemented on the backend branch `phase-1.2-conversation-intelligence` in commit `4ef49c2`, as proposed here: `Retry-After` exposed through CORS, `GET …/turns/latest`, `GET /conversations/capabilities`, and an updated API contract. B4 remains open. The rest of this document is the audit as written.

Audited on 2026-12-28 by reading the backend source. Nothing was executed against the conversation API: the running local backend is on `main`, which has no conversation endpoints.

**How to read this document.** Every statement is tagged:

- **[Verified]**: read in the backend source, at the file and function named.
- **[Proposed]**: a change recommended here. It does not exist yet.

---

## 1. Backend implementation findings

### 1.1 Repository and branch

| Item | Finding |
| --- | --- |
| Main checkout | `DSH-AI-BRAIN-BACKEND` on `main` at `22c09f5`. This is what the local server on port 8000 runs. It has no conversation endpoints; the local database is at alembic `0009`. |
| Conversation branch | `phase-1.2-conversation-intelligence`, checked out in the separate worktree `DSH-AI-BRAIN-BACKEND-phase0`. Local and `origin` both at **`754eaef`**. The worktree is clean. |
| Commit named in the brief (`645e413`) | Present on that branch, **three commits behind its tip**: `588af2f` (Vercel support), `5588cf0` (`QDRANT_ENABLED` switch), `754eaef` (root endpoint). |
| Conversation code changed since `645e413` | Only `app/modules/conversation/retention.py` (purge batching for the new cron). Turns, routes, schemas, errors, CORS rules and the flag are identical at `645e413` and `754eaef`. This audit reads `754eaef`. |
| How it was read | Directly from the worktree, plus a `git fetch` to confirm `origin` (remote refs only). No checkout, no branch switch. |

### 1.2 Files inspected [Verified]

- **Routes:** `app/api/v1/endpoints/conversations.py`, `app/api/v1/router.py`, `app/api/v1/endpoints/cron.py`, `app/api/v1/endpoints/health.py`.
- **Turn orchestration:** `app/modules/conversation/turns.py` (the request-side lifecycle) and `turn_service.py` (the only code that changes a turn's status).
- **Conversations:** `service.py` (store, duplicate check, in-flight check), `models.py` (statuses, transitions, error codes, constraints, indexes).
- **Contract:** `schemas.py` (request and response bodies), `errors.py` (409 codes), `rate_limit.py`.
- **Platform:** `app/core/exceptions.py` (`RateLimitedError`, error envelope), `app/main.py` (CORS), `app/core/config.py` (flags and limits).
- **Operations:** `scripts/recover_conversation_turns.py`, `vercel.json`.
- **Tests (names only):** `tests/integration/test_conversation_turn_api.py`, `test_conversation_rate_limit.py`.

### 1.3 Public conversation API [Verified]

Every route requires an access token and the `conversations.use` permission (`require_permission(Permissions.CONVERSATIONS_USE)`).

| Method and path | Response | Notes |
| --- | --- | --- |
| `POST /conversations` | 201 `ConversationResponse` | |
| `GET /conversations` | `ConversationPage` | |
| `GET /conversations/{id}` | `ConversationResponse` | No turn information. |
| `DELETE /conversations/{id}` | 204 | Turns cascade-delete. |
| `GET /conversations/{id}/messages` | `MessagePage` | Oldest first. No turn information. |
| `POST /conversations/{id}/messages` | 201 `TurnResponse` `{user_message, assistant_message, turn}` | Synchronous. |
| `GET /conversations/{id}/turns/{turn_id}` | `TurnStateResponse` `{turn, assistant_message}` | Read only. |
| `POST /conversations/{id}/turns/{turn_id}/retry` | `TurnStateResponse` | Body `{attempt_count}`. Synchronous. |
| `POST /conversations/{id}/turns/{turn_id}/cancel` | `TurnStateResponse` | |

**Not present:** a list-turns endpoint, a latest-turn endpoint, any capability or config endpoint, streaming, and conversation rename.

**Internal only:** `GET /internal/cron/purge-conversations` is protected by a `CRON_SECRET` bearer token, answers 404 when unset, is excluded from OpenAPI, and does retention purging only. It does **not** recover turns.

`TurnSummary` (the public turn) has exactly these fields: `id, conversation_id, user_message_id, assistant_message_id, status, attempt_count, max_attempts, error_code, retryable, created_at, finished_at`. It never carries the attempt token, worker ID, lease, heartbeat or `next_attempt_at` (`TurnView` docstring; unit test `test_a_view_exposes_no_attempt_internals`).

### 1.4 Documentation drift [Verified]

`docs/CONVERSATION_API_CONTRACT.md` was last changed in `1988cc4` (Phase 1.1) and no longer matches the code:

| Item | Contract document | Code |
| --- | --- | --- |
| Rate limit | 10 messages per minute plus 300 per day | `CONVERSATION_USER_MESSAGES_PER_MINUTE = 20`; no daily limit |
| Turn endpoints | Not described | The three endpoints above exist |

The code was treated as the source of truth throughout this audit.

---

## 2. Q1: `Retry-After` and CORS

### Findings [Verified]

1. **Does the backend send `Retry-After`?** Yes. `RateLimitedError(retry_after_seconds)` in `app/core/exceptions.py` sets the header. The exception handler copies `exc.headers` onto the JSON error response.
   - Conversation sends: `enforce_message_rate_limit` computes the time until the oldest counted message leaves the 60 s sliding window, using the database clock.
   - Logins use the same error.
   - Database-unavailable errors send a fixed `Retry-After: 5` (`app/database/errors.py`).
2. **Format.** Integer **seconds**, always at least 1 (`str(max(1, retry_after_seconds))`). Never an HTTP date.
3. **Exposed through CORS?** **No.** `app/main.py` configures `CORSMiddleware(..., expose_headers=[REQUEST_ID_HEADER])`. `Retry-After` is not a CORS-safelisted response header (those are `Cache-Control`, `Content-Language`, `Content-Length`, `Content-Type`, `Expires`, `Last-Modified`, `Pragma`), so a cross-origin browser script cannot read it.
4. **In `expose_headers`?** No. Only the request-ID header is listed.
5. **Does the frontend keep response headers?** Yes.
   - `toApiError` passes `error.response.headers` to `httpErrorFromBody`; `readHeader` reads them case-insensitively.
   - `parseRetryAfter` accepts digit strings, which is the backend's format.
   - `stream-client.ts` passes `response.headers` as well.
   - The frontend calls the API cross-origin: `VITE_API_BASE_URL`, with no Vite proxy. So the header is present on the wire but `undefined` in the browser, and the UI falls back to "wait a minute".
6. **Is this tested?** The backend test `test_conversation_rate_limit.py` asserts `Retry-After` on the response, but without an `Origin` header, so CORS exposure is not tested.

### Recommendation [Proposed: backend change B1]

The smallest safe change is one line in `app/main.py`:

```python
expose_headers=[REQUEST_ID_HEADER, "Retry-After"],
```

- **Safe.** The value is a wait in seconds that the backend already chose to send. Origins stay restricted to `CORS_ORIGINS`, and the production validator still forbids wildcards. No other header becomes readable.
- **Test.** Add an integration test that sends `Origin: http://localhost:5173` to a rate-limited `POST …/messages` and asserts `Access-Control-Expose-Headers` contains `Retry-After`.
- **Frontend.** No change needed. `retryAfterSeconds` and the "Please wait N seconds" text already exist and are tested.

---

## 3. Q2: Latest turn after reload

### Findings [Verified]

- **Turns are created only while the assistant is enabled** (`turns.process_turn`). While it is disabled, `service.add_message` stores the message and no turn exists. Conversations can therefore mix messages with turns and messages without them.
- **The only turn read is `GET …/turns/{turn_id}`** (`turns.read_turn` → `turn_service.get_turn`):
  - **Ownership:** one query joining `Conversation` with `service.visible_to(actor)` (`user_id = actor.id AND expires_at > now()`).
  - **Permission:** `service._require(actor)` checks `conversations.use`.
  - **Not found:** another user's turn, an expired conversation, or an unknown ID all return 404 `not_found` ("Turn not found.").
  - **Reply:** when `assistant_message_id` is set, the reply is loaded through the same visibility join.
- **Where the frontend can learn a turn ID today:**
  - the `POST …/messages` response (`turn.id`);
  - a 409 `duplicate_message` (`details[0].turn_id`, `turn_status`, `assistant_message_id`);
  - a 409 `turn_in_progress` raised by `in_flight_turn` (`details[0].turn_id`, `status`, `attempt_count`). The variant raised by the unique-index race carries **no** details.
  - Turn 409s from retry and cancel (`_state_details`).
- **Nothing in the conversation or message responses names a turn.** After a reload, reopening a conversation, switching conversations or signing in again, the frontend therefore cannot learn:
  - that the latest message's reply **failed** and can be retried;
  - that it was **cancelled**;
  - that a turn is still **processing** (and is blocking new messages).

  It finds out only by sending a message and getting 409 `turn_in_progress`.
- **There is no `/turns/latest` route.** Note that a request to `GET …/turns/latest` today matches `/turns/{turn_id}`, fails UUID validation and returns **422**.
- **Data support:** the index `ix_conversation_turns_conversation_created (conversation_id, created_at, id)` and the unique index `uq_conversation_turns_user_message (user_message_id)` already exist. At most one turn per conversation can be in flight (`uq_conversation_turns_in_flight`).

### Is a new endpoint needed?

**Yes.** None of the six situations in the brief (reload, reopen, switch, session interruption, a failed turn, a cancelled turn) can be recovered with the current API without sending a message first. Two alternatives were rejected:

| Alternative | Why not |
| --- | --- |
| A list endpoint, `GET …/turns?page=` | Pagination for something only the newest item of is ever used. Larger surface. |
| Embedding `latest_turn` in `ConversationResponse` | Changes a response used by the list endpoint too, and adds a turn query per list row. |

### Recommendation [Proposed: backend change B2]

`GET /api/v1/conversations/{conversation_id}/turns/latest`

**Response: 200 `LatestTurnResponse`.** This follows the existing conventions: `TurnSummary` and `MessageResponse` reused, and `null` for "no turn", as `TurnResponse.turn` already does while the assistant is disabled.

```python
class LatestTurnResponse(BaseModel):
    """The conversation's most recent turn and, once completed, its reply; both null when the
    conversation has no turn (for example, every message was sent while the assistant was disabled)."""
    turn: TurnSummary | None
    assistant_message: MessageResponse | None
```

**Rules:**

- **Authorization:** `require_permission(CONVERSATIONS_USE)`, `service._require(actor)`, and the `visible_to(actor)` filter on the conversation.
- **404 `not_found`** when the conversation is another user's, expired or unknown. This is the same answer as every other route, so existence is never revealed.
- **200 with `{turn: null, assistant_message: null}`** when the conversation exists but has no turn. Do not use 404 for this: it would be indistinguishable from "conversation not found".
- **"Latest" means the turn of the highest-numbered user message.** Order by `ConversationMessage.sequence_number DESC`, joining through `user_message_id`. Do not order by `ConversationTurn.created_at`: it is transaction-start time (`now()`), which can disagree with message order when two transactions race for the conversation lock. Sequence order matches the history the user sees.
- **Read only:** no row locks, no recovery side effects, no audit event. Ordinary reads are not audited today either.
- **Every status is returned** (`pending`, `processing`, `completed`, `failed`, `cancelled`), with the existing `retryable` flag.
- **Route order matters.** Declare the `/turns/latest` route **before** `/turns/{turn_id}` in `conversations.py`. Otherwise FastAPI matches `{turn_id}` first and returns 422.
- **Efficiency:** one query (or two: visibility, then the turn). It uses `uq_conversation_messages_conversation_sequence` and `uq_conversation_turns_user_message`; a conversation has at most one turn per user message, so the scan is bounded by the conversation's size. No pagination.

**Frontend rule.** Show the latest turn only if `turn.user_message_id` is the newest **user** message in the loaded history. Otherwise the turn answers an older message (later messages were sent while the assistant was disabled) and nothing should be shown for it.

---

## 4. Q3: Assistant-enabled state

### Findings [Verified]

- `CONVERSATION_ASSISTANT_ENABLED: bool = False` in `app/core/config.py`. The production validator does not force it, but the comment and the `turns.py` docstring state it must stay off for real users until the safety screen and policy D5 exist.
- **No endpoint exposes it.** `GET /health` returns `{status, application, version}` and `/health/ready` returns dependency checks only. `/auth/me` returns user, roles and permissions. The root endpoint returns name, version and the health path. There is no config or capability route.
- **The send response is a reliable signal, after the fact.**
  - Disabled → `turn` is always `null` (`process_turn` returns `TurnOutcome(user_message, None, None, None)`).
  - Enabled → `accept_turn` always creates a turn, so `turn` is never `null`.
  - Therefore `turn === null` exactly means "the assistant was disabled when this message was stored". Step 4 already uses it.
- Retry while disabled is refused with 409 `assistant_disabled`, and nothing is touched. Cancel works in either setting.
- **The gap is "before the first send":** the page cannot say "replies are off" until the user has sent something, and the state cannot survive a reload.

### Recommendation [Proposed: backend change B3]

Do **not** expose environment variable names or raw settings. Add a small, authenticated capability read that answers in product terms:

`GET /api/v1/conversations/capabilities` → 200

```json
{ "assistant_replies": false, "message_max_chars": 4000 }
```

- **Who can read it:** `require_permission(CONVERSATIONS_USE)`, the same audience as every other conversation route. It is not public, because unauthenticated callers have no use for it.
- **Fields:**
  - `assistant_replies`: derived from `CONVERSATION_ASSISTANT_ENABLED`.
  - `message_max_chars`: from `CONVERSATION_MESSAGE_MAX_CHARS`, so the frontend's hard-coded 4,000 can follow the server. This field is optional: drop it if a single-purpose response is preferred.
- **Never included:** limits other than the message length, rate-limit thresholds, leases, timeouts, provider names, environment or deployment details.
- **Route order matters.** Declare it **before** `GET /conversations/{conversation_id}`, for the same reason as `/turns/latest` (`conversation_id` is UUID-typed, so `capabilities` would otherwise be a 422).
- **Cache:** `Cache-Control: no-store`, or a short max-age. The value changes only on redeploy.
- **The send-response signal stays authoritative.** If the flag is flipped between the capability read and a send, the send response wins.

---

## 5. Turn lifecycle API contract

### 5.1 Statuses and transitions [Verified: `models.py`; mirrored by a database trigger from migration 0012]

```
                 claim                       complete
   pending ───────────────► processing ─────────────────► completed (terminal)
     │  ▲                    │   │   │
     │  │ requeue (async)    │   │   └── fail / recovery ──► failed ──┐
     │  └────────────────────┘   │                            ▲        │ owner retry
     │                            └── owner cancel ──┐        │        ▼
     └── owner cancel ───────────────────────────────┴──► cancelled   pending ─► (claimed at once)
                                                          (terminal)
```

**Allowed transitions:**

- pending → processing
- pending → cancelled
- processing → completed
- processing → failed
- processing → pending (asynchronous requeue only)
- processing → cancelled
- failed → pending (owner retry)

Anything else, and any change to a completed or cancelled turn, is refused by the database. Failed is terminal unless the owner retries.

**Error codes** (`TurnErrorCode`, a closed list):

- `provider_timeout`
- `provider_unavailable`
- `provider_rejected`
- `invalid_reply`
- `processing_error`
- `worker_lost`
- `conversation_expired`
- `conversation_advanced`
- `owner_unauthorized`

**Retryable** (`RETRYABLE_ERRORS`): `provider_timeout`, `provider_unavailable`, `invalid_reply`, `processing_error`, `worker_lost`. The API's `retryable` flag is true only when the turn is `failed`, its code is retryable, and `attempt_count < max_attempts` (default 3).

### 5.2 Operation by operation [Verified]

| Operation | Who | Behaviour |
| --- | --- | --- |
| **Message acceptance**, assistant disabled (`service.store_turn`) | Owner, via `POST …/messages` | In order: length check → rate limit (per-user advisory lock; 429 before anything is locked or written) → `allocate_sequence` (conversation row lock; 404 if not visible) → duplicate check (409 `duplicate_message` with stored IDs) → in-flight check, which recovers an expired-lease turn in the same transaction (decision O6) or returns 409 `turn_in_progress` → store → commit. **No turn is created.** |
| **Turn creation**, assistant enabled (`turn_service.accept_turn`) | Owner, via `POST …/messages` | Same order. The message and the turn are written in one transaction, and the turn is created **already `processing`** and claimed by the request (`claim_as=worker_id()`), with `attempt_count = 1` and a lease of `CONVERSATION_TURN_LEASE_SECONDS` (120). On 409 `turn_in_progress` **nothing** is stored. |
| **Turn claiming** (`claim_next`) | Asynchronous worker | `SELECT … FOR UPDATE SKIP LOCKED` on the oldest due `pending` turn; re-checks that the owner holds `conversations.use`. **It has no caller anywhere in `app/` or `scripts/`: there is no asynchronous worker today.** |
| **Lease renewal** (`renew_lease`) | The attempt holder | A heartbeat every lease/3 seconds while deciding (`decide_within_lease`). Compare-and-set on `status = processing`, the same `attempt_id` and an unexpired lease (database clock). Otherwise `LeaseLost`, and an expired lease is never revived. |
| **Completion** (`complete_turn`) | The attempt holder | Locks the conversation, then the turn, and proves ownership of the attempt. Fails instead with `conversation_expired`, `owner_unauthorized` or `conversation_advanced` when applicable. Otherwise stores the reply at the next sequence number and marks the turn `completed`, in one transaction. |
| **Failure** (`fail_turn`) | The attempt holder | Requires ownership of the attempt. The synchronous path always ends `failed` with a code. Decision deadline: `CONVERSATION_TURN_TIMEOUT_SECONDS` (60) → `provider_timeout`. |
| **Retry** (`POST …/retry`, `turn_service.retry_turn`) | Owner | Refused with 409 `assistant_disabled` while disabled. Otherwise, under conversation and turn locks, it is refused when: <br>• the status is not `failed`, or `attempt_count` differs from the body → `turn_state_changed`; <br>• the code is not retryable → `turn_not_retryable`; <br>• no attempts are left → `turn_attempts_exhausted`; <br>• it is not the latest message → `turn_not_latest`; <br>• another turn is in flight → `turn_in_progress`. <br>If allowed: failed → pending → claimed (`processing`) and decided **synchronously in the same request**. Audited. |
| **Cancellation** (`POST …/cancel`, `turn_service.cancel_turn`) | Owner, in either assistant setting | Under conversation and turn locks: a `pending` or `processing` turn becomes `cancelled`, and the lease and token are cleared, so the running attempt gets `LeaseLost` and stores nothing. Cancelling an already cancelled turn returns it unchanged (200). A completed or failed turn → 409 `turn_state_changed`. Audited. |
| **Expired-lease recovery**, on a new message (`release_expired_turn`) | Inside the owner's message transaction | A `processing` turn whose lease expired becomes `failed`/`worker_lost` (never requeued), and the new message is accepted. A live lease or a `pending` turn → 409 `turn_in_progress`. |
| **Expired-lease recovery**, by an operator (`recover_expired`, `scripts/recover_conversation_turns.py`) | Operator command | Batches with `SKIP LOCKED`, always `requeue=False`: turns become `failed`/`worker_lost`, or `failed`/`conversation_expired`. Audited with counts. **Not scheduled:** there is no cron for it. |
| **Read** (`GET …/turns/{id}`) | Owner | Read only. **Does not recover:** a turn whose request died (process killed, Vercel `maxDuration` of 120 s) shows `processing` until the next message from that user in that conversation, or until an operator runs recovery. |

### 5.3 What the frontend may invoke [Verified]

| Allowed (public, owner-scoped) | Never exposed (internal) |
| --- | --- |
| Send message, read turn, retry turn, cancel turn, plus the conversation and message reads | Claim, renew, complete, fail, recover. The attempt token, worker ID, lease and heartbeat times. The cron endpoint (server-to-server secret). |

### 5.4 What the frontend will actually see

- **Assistant disabled (the current and required setting):**
  - `turn` is always `null` on send.
  - Retry → 409 `assistant_disabled`.
  - Turns appear **only** if left over from a period with the assistant enabled. Such a turn can block new messages (409 `turn_in_progress`) until it is cancelled, or until its expired lease is recovered by the next message.
- **Assistant enabled (synchronous mode):**
  - A send returns with the turn already `completed` (with the reply) or `failed` (with a code). Rarely, a turn the request lost meanwhile (`cancelled`) comes back with no reply.
  - `pending` is essentially unobservable: there is no worker, and both accept and retry claim at once.
  - `processing` is observable only by a second tab or request during a running send, or for a turn whose request died.
- **Consequence:** turn polling is a fallback for unknown outcomes and stuck turns, **not** the main path. No polling loop is needed after an ordinary successful send.

---

## 6. Required frontend changes (Step 5)

These reuse the existing modules; nothing is duplicated.

**Already present and matching the backend [Verified against `api.ts` and `types.ts`]:**

- `getTurn`, `retryTurn(cid, {id, attemptCount})` (90 s timeout) and `cancelTurn`.
- The `Turn` and `TurnState` types; `retryable` and `errorCode` are mapped.
- `readTurnRef` and `readDuplicate` parse exactly the `details` shapes in `_state_details` and `_duplicate`.
- `describeTurnOutcome` covers the error codes.
- `TURN_REQUEST_TIMEOUT_MS` (90 s) is longer than the backend's 60 s decision deadline plus context loading. Keep it above `CONVERSATION_TURN_TIMEOUT_SECONDS`.

**Recommended changes:**

1. **`hooks/useConversation.ts`**: add the latest turn to the screen state after the history loads. This needs B2. Until B2 exists, keep using only the turns learned during the session.
2. **New `hooks/useTurn.ts`**, a small state machine per latest turn:
   - **Retry:** only when `turn.retryable`. Send `attemptCount` from the turn shown. Use a ref guard as in `useMessageSender`.
   - **Cancel:** only for `pending` or `processing`.
   - **Refresh** (`getTurn`) after an unknown outcome, or for a `processing` turn. Use bounded backoff (for example 2, 4, 8 … seconds, up to 30), stop on unmount or a terminal status, and never in the background without a visible state. **No polling after an ordinary completed or failed send.**
3. **`hooks/useMessageSender.ts`**:
   - **409 `duplicate_message` with `turnId`:** besides `refreshLatest`, load that turn so its failure or progress is shown. Today only the messages are reloaded.
   - **409 `turn_in_progress`:** if `readTurnRef` gives a turn, load it and offer "Cancel the earlier reply" (or "Wait"). Without details (the index-race variant), fetch the latest turn (B2). Today the message just shows "Not sent".
   - **429:** no change. Once B1 ships, the exact wait appears automatically.
4. **`components/MessageStatus.tsx` / `MessageList.tsx`**:
   - Show a turn note with **Retry reply** (when retryable) or **Cancel** (when in flight).
   - Show "Preparing a reply…" only while a real turn is `processing`.
   - Never show raw codes, turn IDs or attempt counts. An "attempt 2 of 3" display is optional and needs product approval.
5. **`components/MessageComposer.tsx`**: none required. Optionally use `message_max_chars` from B3 instead of the constant.
6. **Assistant state:** read B3's `assistant_replies` when the conversation screen opens, to show the note before the first send and to hide retry when replies are off. Keep `turn === null` from the send response as the authoritative per-message signal.
7. **`errors.ts`**: add text for the retry and cancel 409s in context. Most already exist: `turn_state_changed`, `turn_not_retryable`, `turn_attempts_exhausted`, `turn_not_latest` and `assistant_disabled` are present in `CODE_TEXT`.

---

## 7. Required backend changes

Each is **[Proposed]**, small and additive, with no migration (the existing tables and indexes suffice).

| ID | Change | Needed for | Size |
| --- | --- | --- | --- |
| **B1** | `expose_headers=[REQUEST_ID_HEADER, "Retry-After"]` in `app/main.py`, plus a CORS test with `Origin` | Q1: exact wait on 429 | One line plus a test |
| **B2** | `GET /conversations/{id}/turns/latest` → `LatestTurnResponse` (section 3), declared before `/turns/{turn_id}`, plus integration tests for owner, other user, expired, no turn, each status, and order after messages sent while disabled | Q2: turn state after reload, switching, sign-in | One service function, one route, one schema |
| **B3** | `GET /conversations/capabilities` → `{assistant_replies, message_max_chars}` (section 4), declared before `/{conversation_id}`, plus tests for permission and values | Q3: state before the first send | One route, one schema |
| **B4** (optional) | Schedule turn recovery: add `recover_expired` (`requeue=False`) to the existing cron job, or a second cron path with the same secret | A turn whose request died stays `processing` until the next message or a manual run | Small. The frontend workaround is to offer Cancel. |
| **B5** (docs) | Update `docs/CONVERSATION_API_CONTRACT.md`: the turn endpoints, rate limit 20/min and no daily limit, B1–B3 once merged | Contract accuracy | Docs only |

**Not recommended:** exposing leases, heartbeat times or `next_attempt_at` to show progress. That would break the "never part of `TurnView`" rule. If a "stuck" signal is ever needed, add a derived boolean (for example `stale: true` when the lease expired) rather than timestamps.

---

## 8. Security considerations

- **The backend remains the only authority.** Every turn operation re-checks `conversations.use` and ownership with `visible_to`; retry and cancel take conversation and turn row locks. The frontend must show Retry and Cancel as *offers* and act on the backend's answer (`retryable`, the 409 codes), never on local state alone.
- **Existence is not revealed.** Another user's, expired and unknown conversations or turns are all 404. B2 must keep this: "no turn" is a 200 with nulls, never a 404.
- **State rules are untouched.** Compare-and-set updates, the transition trigger, `uq_conversation_turns_in_flight`, attempt-token fencing and lease checks all stay server-side. The frontend sends only `attempt_count` (an optimistic-concurrency token it read from the backend), never an attempt ID.
- **No internal data leaves the backend.** `TurnSummary` stays as it is; B2 and B3 add no internal fields. The capability endpoint answers in product terms, not environment variables, and requires authentication.
- **Error handling stays safe.**
  - The frontend continues to show its own text for every code.
  - Backend `message` fields stay unused, including the `message` inside `duplicate_message` details.
  - Turn error codes are mapped, never displayed.
- **Privacy.** The backend logs carry stages and codes only (`test_turn_requests_never_log_the_text_or_tokens`). The frontend must not log message content, turn IDs or attempt data either.
- **The assistant stays disabled.** Nothing proposed here enables it; B3 only reports it.

---

## 9. Testing requirements

**Backend (with B1–B3):**

- **CORS:** a rate-limited send with an allowed `Origin` exposes `Retry-After`; a disallowed origin gets no CORS headers.
- **Latest turn:**
  - owner sees it; another user gets 404; an expired conversation gets 404; without `conversations.use` → 403;
  - a conversation with no turn → 200 with nulls;
  - each status, with a reply only when completed;
  - order follows the user-message sequence, including messages sent while disabled after a turn;
  - `/turns/latest` is not swallowed by `/turns/{turn_id}`;
  - no writes and no audit event.
- **Capabilities:** permission required; the values follow the settings; `/conversations/capabilities` does not collide with `/{conversation_id}`.
- **Existing suites** (`test_conversation_turn_api.py`, turn service, recovery, rate limit) still pass, against **local Docker Postgres only**.

**Frontend (Step 5), with mocked API like Steps 3–4:**

- Latest turn shown only when it answers the newest user message.
- Retry: only when `retryable`; sends the seen `attemptCount`; double-click sends once; each 409 is explained; 409 `assistant_disabled` hides Retry.
- Cancel: in-flight only; idempotent; a 409 `turn_state_changed` refreshes the turn.
- `turn_in_progress` on send: with details → load the turn and offer Cancel; without details → fetch the latest turn.
- Duplicate with `turnId`: the turn is loaded and shown.
- Refresh backoff: stops on terminal status and on unmount; no polling after a normal send.
- `Retry-After` text when the header is readable, the fallback when not.
- Capability: note shown before the first send when replies are off.
- No raw codes, IDs or backend text in the DOM.

**Integration (later, once approved):** run against the conversation branch on local Docker Postgres. This needs migrations 0010–0012 applied locally, which is **not authorised yet**. Keep `CONVERSATION_ASSISTANT_ENABLED=false`; enabled-path behaviour is covered by the backend's own integration tests.

---

## 10. Recommended Step 5 implementation sequence

1. **Backend B1 (CORS).** No frontend change. Can ship any time.
2. **Backend B2 and B3,** with tests. Then update the API contract document (B5).
3. **Step 5.2, frontend turn plumbing** (works with the existing endpoints, mocked tests):
   - `useTurn` with retry, cancel and refresh;
   - handling for `duplicate_message` with a turn and for `turn_in_progress`;
   - turn notes and actions in `MessageStatus`.
4. **Step 5.3, frontend reload state** (needs B2): load the latest turn with the history, and apply the newest-user-message rule.
5. **Step 5.4, frontend capability** (needs B3): replies-off note before the first send; hide Retry when off.
6. **Step 5.5, integration:** once migrations 0010–0012 are approved for the **local** database, run the frontend against the conversation branch with the assistant disabled, then with the backend's enabled-path tests.
7. **Optional:** B4 (scheduled recovery), once the deployment plan confirms the cron budget.

### Can Step 5 begin?

- **Step 5.2 can begin now.** Every endpoint it uses exists and its behaviour is verified here.
- **Steps 5.3 and 5.4 should wait for B2 and B3.** Without them, the frontend would have to guess turn state after a reload, or infer capabilities from failures.
- **B1 is independent and tiny.**
- **Practical caveat:** with the assistant disabled (required), real turns are rare, so the Step 5 UI will mostly be exercised by tests and by leftover turns from enabled periods.
