# Phase 1.3 Step 5.2 — In-Session Turn Lifecycle Integration

Status: implemented on `main` (uncommitted at time of writing), base commit `feaa7c0`.
Scope: turn status display, retry, cancel, conflict handling and message/turn sync **within one open
conversation screen**. Reload recovery (Step 5.3) and capabilities (Step 5.4) are out of scope.

Backend reference: `docs/CONVERSATION_API_CONTRACT.md` in the backend repo, branch
`phase-1.2-conversation-intelligence` at `4ef49c2`. Note: the Step 5.2 brief describes the backend
enhancements (B1–B3, B5) as uncommitted. They are committed and pushed in `4ef49c2`. Step 5.2 does
not use them yet; they belong to Steps 5.3 and 5.4.

## 1. Files

| File | Change |
| --- | --- |
| `src/features/conversations/hooks/useTurns.ts` | **New.** Per-screen turn tracker: read, retry, cancel, stale-response guard, duplicate-action guard. |
| `src/features/conversations/errors.ts` | Adds `describeTurnStatus` and `describeTurnActionError`, both returning frontend-written text. |
| `src/features/conversations/components/MessageStatus.tsx` | Adds `TurnStatusLine`, which shows the status text, the error, and the Retry / Check again / Cancel buttons. |
| `src/features/conversations/components/MessageBubble.tsx` | The `note` prop is replaced by `detail?: ReactNode`, rendered under the timestamp. |
| `src/features/conversations/components/MessageList.tsx` | The `notes` prop is replaced by `turns` plus `onRetryTurn` / `onCancelTurn` / `onRefreshTurn`. |
| `src/features/conversations/hooks/useMessageSender.ts` | `onAlreadyStored` receives the duplicate's details. Adds `onTurnInProgress`. |
| `src/features/conversations/pages/ConversationDetailPage.tsx` | Wires `useTurns` to sends, duplicates, conflicts and the message list. |
| `src/features/conversations/pages/ConversationTurns.test.tsx` | **New.** 28 tests. |

## 2. API used

All three functions already existed in `api.ts` (Step 2). Each returns `TurnState { turn, assistantMessage }`.

| Function | Endpoint | Used for |
| --- | --- | --- |
| `getTurn(cid, turnId, signal)` | `GET /conversations/{cid}/turns/{turnId}` | "Check again", follow-up reads after an unknown outcome or a 409, and loading a turn named in a 409's details |
| `retryTurn(cid, {id, attemptCount}, signal)` | `POST …/turns/{turnId}/retry` with `{attempt_count}` | "Retry reply" |
| `cancelTurn(cid, turnId, signal)` | `POST …/turns/{turnId}/cancel` | "Cancel reply" |

`attempt_count` is sent only as the backend's optimistic-concurrency token. It is never displayed.

## 3. States

The status is shown under the **user message the turn answers**, never as a fake assistant bubble.

| Backend status | Shown | Actions |
| --- | --- | --- |
| `pending` | "Waiting for the reply to start." | Check again, Cancel reply |
| `processing` | "Preparing a reply…" | Check again, Cancel reply |
| `completed` | The stored assistant message appears in the history. No status line. | — |
| `failed` | An explanation by error code (from `describeTurnOutcome`, e.g. "The reply took too long to prepare.") | Retry reply, **only** if the backend's `retryable` is true and replies are not known to be off |
| `cancelled` | "The reply was cancelled. Nothing will be added for this message." | — |
| no turn (assistant disabled) | Existing note: "Your messages are saved. Replies are not available at the moment." | — |

Nothing animates and nothing polls. The backend processes turns synchronously and has no worker, so
in practice a send returns `completed`, `failed` or no turn. `processing` is seen only for a request
that died mid-way. In that case "Check again" is the user's way to read it again.

## 4. Retry

- Offered from the backend's `retryable` field. The client applies no attempt counting of its own.
- **One request per turn.** A ref-based guard drops repeat clicks, and the button is also disabled, labelled "Retrying…". A retry is also disabled while a send is in flight.
- On success the turn is replaced and any assistant message is merged into the history by id. No new user message is created. `sendMessage` is never called.
- On a 409 (`turn_state_changed`, `turn_not_retryable`, `turn_attempts_exhausted`, `turn_not_latest`, `turn_in_progress`, `assistant_disabled`): an explanation is shown, then the turn is **read once** so the buttons match the backend. If the details name a different turn, that turn is loaded too.
- `assistant_disabled` also switches the screen to "replies not available", which hides Retry everywhere.
- Unknown outcome (network or timeout): "We could not confirm the retry. The reply’s current state is shown." followed by one read. The client never re-sends.
- 429: "Please wait N seconds…" when `Retry-After` is readable, otherwise "Please wait a minute…". The backend does not rate-limit retry today, so this path is defensive.
- There is no automatic retry.

## 5. Cancel

- Offered only for `pending` or `processing`. Same one-request guard; while it runs the button reads "Cancelling…" and Check again is disabled.
- Success shows the cancelled text. The copy says that nothing will be added; it does not say that processing stopped instantly.
- Already cancelled: the backend returns 200 unchanged, which displays the same way.
- Already completed or failed (409 `turn_state_changed`): "The reply finished before it could be cancelled." Then one read, which shows the reply or the failure.
- Expired lease or lost worker: the backend reports this as a state change or as `failed`/`worker_lost`, and the follow-up read shows it. Lease details never reach the frontend.
- Unknown outcome: "We could not confirm the cancellation…" followed by one read.

## 6. Conflicts on send

| Response | Handling |
| --- | --- |
| 409 `turn_in_progress` | The message is kept (marked not sent, with the existing explanation). The newest page is reloaded. If details name a turn, it is loaded and shown under *its* message with Cancel / Check again. Nothing is auto-submitted. |
| 409 `duplicate_message` | Treated as stored: the history is reloaded and the local copy is reconciled by id, so one copy remains. If details carry `turn_id`, that turn is loaded. |
| 409 `assistant_disabled` (on retry) | The user's message stays. The replies-unavailable note appears and Retry is hidden. |
| 429 | `Retry-After` is used when exposed (it is, since backend B1). Otherwise a generic fallback is shown. |
| any | Backend `message` text is never rendered. All copy comes from `errors.ts`. |

## 7. Message ↔ turn association

`useTurns` stores turns keyed by `turn.userMessageId`, which the backend supplies. `MessageList`
renders a status line for a user message only when the stored turn's `userMessageId` equals that
message's id. A turn whose message is not in the loaded history shows nothing. A user message with no
turn shows no status line.

## 8. State synchronisation

- **No stale overwrites.** Each turn has a generation counter. Every read, action and tracked send result takes a new generation, and a response is applied only if its generation is still current **and** the screen is still mounted.
- **No leaks between conversations.** `ConversationScreen` is keyed by conversation id, so switching conversations unmounts the tracker. Its AbortController cancels in-flight requests and late answers are discarded.
- **Reopening** a conversation loads history from the server with a fresh, empty tracker. Turn state from the earlier visit is intentionally not kept; restoring it is Step 5.3 (`GET /turns/latest`).
- No new state library, no shared cache, no polling, streaming, WebSockets, SSE or simulated typing.

## 9. Security

- The frontend is not the authorization boundary. Every action is re-checked by the backend, and the backend's answer wins.
- Conversation ids come from the validated route parameter. Turn ids come only from backend responses.
- Never displayed: turn ids, attempt counts, attempt tokens, worker ids, lease data, error codes, or raw backend messages. Tests assert that the page text contains none of them.
- No conversation content is logged.

## 10. Tests

`src/features/conversations/pages/ConversationTurns.test.tsx`, 28 tests, mapped to the brief:

| # | Requirement | Test(s) |
| --- | --- | --- |
| 1 | Pending | shows a pending turn as waiting |
| 2 | Processing | shows a processing turn as preparing, without polling |
| 3 | Completed | shows a completed turn as its stored reply |
| 4 | Failed | explains a failed turn; no Retry when not retryable |
| 5 | Cancelled | explains a cancelled turn without a reply |
| 6 | Retry success | retries the same turn, adds the reply, sends no new message |
| 7 | Retry failure | 500 explanation; 409 refresh; lost answer re-reads once |
| 8 | Duplicate retry | sends one retry however often it is pressed |
| 9 | Cancel success | cancels and says no reply will be added |
| 10 | Cancel failure | 500 keeps the turn; 409 after completion shows the reply |
| 11 | Duplicate cancel | sends one cancel however often it is pressed |
| 12 | Active-turn conflict | shows the blocking turn and sends nothing more |
| 13 | Duplicate message | treated as stored, one copy, its turn shown |
| 14 | Assistant disabled | retry 409 hides Retry and shows the note; no-turn sends show no processing state |
| 15 | Rate limit | send with and without `Retry-After`; retry with `Retry-After` |
| 16 | Switching conversations | state stays with its conversation; reopening starts clean |
| 17 | Stale responses | older read cannot overwrite newer state; answers after unmount ignored; disallowed actions make no call |
| 18 | Association | turn only under its message; unknown message shows nothing |

Writing test 17 found a bug: a response that resolved after unmount, despite the abort, could still
add a reply. `isCurrent` now also requires that the screen be mounted.

Results at the time of writing: conversation tests 5 files / 113 passed; full suite 22 files / 259
passed; `tsc -b` clean; oxlint exit 0; `vite build` OK.

## 11. Limitations

- Turn state lives only as long as the open screen. After a reload or a revisit, a failed or processing turn is not shown until Step 5.3.
- A `processing` turn left by a dead request stays `processing` on the backend until the next message or an operator recovery. The UI can only offer Check again and Cancel.
- Real backend integration was not verified. All behaviour is tested against mocked API functions that follow the contract. The local backend server is stopped.
- The assistant is disabled in all environments used, so the completed, failed and retry paths have not been seen end to end.

## 12. Remaining work

- **Step 5.3 — reload recovery:** on load, call `GET /conversations/{id}/turns/latest` and `track()` the result, so a failed or processing turn reappears after a reload.
- **Step 5.4 — capabilities:** call `GET /conversations/capabilities` to learn whether replies are on and what the message size limit is, instead of inferring "replies unavailable" from a send result.
