# Phase 1.3 Step 5.8 — Message Delivery Status Correction

Date: 2026-12-29. Frontend only. Fixes finding F1 of `PHASE_1_3_STEP_5_7_COMPLETE_INTEGRATION_AUDIT.md`.

| Item | Value |
| --- | --- |
| Repository | `DSH-AI-BRAIN-FRONTEND`, branch `main` |
| Base | `4fcdcd3` (Step 5.7 audit), clean, equal to `origin/main` |
| Backend | Not changed, not run. Its error semantics were read from `phase-1.2-conversation-intelligence` at `d4ac0f4`. |
| State | Uncommitted |

## 1. Original problem

When sending a message failed with an HTTP 5xx, the frontend showed **"Not sent"** and offered **Edit**,
although the backend may already have stored the message:

1. The frontend sends a message.
2. With replies on, the backend's `accept_turn` stores the user message and its turn, and **commits**.
3. Preparing the reply fails, and even recording the failure fails.
4. The backend answers `500 turn_failed`.
5. The frontend says "Not sent". Edit resubmits the text with a **new** `client_message_id`.
6. The conversation can end up with the same message twice.

A gateway 502 or 504, or a 503 from a database lost mid-commit, leaves the outcome just as unknown.

## 2. Root cause

`useMessageSender` treated only `network` and `timeout` errors as "unknown". Every other failure,
including any 5xx, became `failed`. That covered even a `TypeError` thrown while reading a
malformed 2xx body, after the message had been stored. The `PendingMessage` documentation listed
"server error" as "did not store it". The rule was "unknown only when no answer came back". It
should have been "not sent only when the answer proves nothing was stored".

### State transitions before the fix

| Send result | State | Actions |
| --- | --- | --- |
| Success | Removed from pending; stored message shown | — |
| `network` or `timeout` | `unknown` ("Not confirmed") | Send again (same id) |
| 409 `duplicate_message` | Newest messages reloaded; pending removed. If the reload failed: `unknown` | — |
| 404 or invalid id | Conversation reloaded, then shown as not found | — |
| **Anything else, including 5xx and unreadable answers** | `failed` ("Not sent") | Send again (same id), **Edit (new id)** |

Unchanged by this step:
- The client id is created once per submission (`newClientMessageId()` in `send`).
- `resend` reuses the id and content and creates no new pending entry.
- A ref guard allows one request at a time.
- Nothing is retried automatically.
- `takeBack` (Edit) works only for `failed`.

## 3. Delivery state classification

New in `errors.ts`: `classifySendFailure(error)` returns `'stored' | 'not_stored' | 'unknown'`. It is
part of the existing error helpers; there is no parallel error system. Each "not stored" entry
was checked against the backend code.

| Outcome | Errors | Backend evidence |
| --- | --- | --- |
| **stored** | 409 `duplicate_message` | `duplicate_of` finds the earlier message with this client id |
| **not stored** | 401 | Authentication dependency; the route never runs |
| | 403 | `require_permission(conversations.use)`; the route never runs |
| | 404 | Conversation not visible; nothing written |
| | 413 | `BodySizeLimitMiddleware` refuses before the route |
| | 422 | Request validation and `check_message_length`, both before any write |
| | 429 | `enforce_message_rate_limit`, before any lock or write |
| | 409 `turn_in_progress` | `accept_turn`: "nothing is stored (neither message nor turn)"; rolled back |
| | 409 `conflict` | The commit raised `IntegrityError` and was rolled back ("could not be stored") |
| | local `invalid_id` | Refused before any request |
| **unknown** | `network` (including connection reset), `timeout` | No answer |
| | every 5xx (500 `internal_error`, 500 `turn_failed`, 502, 503, 504, …) | `turn_failed` follows a committed message; a 503 can follow a commit lost in transit; gateways know nothing |
| | any other 4xx (for example 400 or 408 from a proxy), a 409 with any other code, an HTTP error without a status | Does not prove that nothing was stored |
| | any non-`ApiError` (for example a `TypeError` from an unreadable 2xx) or `ApiError` kind `unknown` | The request may have succeeded |

`cancelled` is still ignored, as before. It happens only when the screen unmounts; sends pass no
abort signal.

## 4. Error mapping changes

`useMessageSender` now branches on `classifySendFailure`:

| Outcome | Result |
| --- | --- |
| `stored` | The existing duplicate path: newest messages reloaded and the stored copy shown once. If the reload fails: `unknown`. |
| `not_stored` with 404 or `invalid_id` | The existing conversation-gone path. |
| `not_stored` otherwise | `failed` ("Not sent"). The existing `turn_in_progress` and 403 callbacks are unchanged. |
| `unknown` | `unknown` ("Not confirmed"). |

- `isOutcomeUnknown`, used by turn retry and cancel, is unchanged, as are `describeConversationError` and all other mappings.
- No backend text is shown. The new text is written by the frontend.

## 5. Stable message identity

- The id is created once, on submit, and stored on the pending entry with its content.
- A "Not confirmed" entry keeps its id, content, place (after the stored history, in submission order) and pending state.
- **Send again** calls `resend`, which:
  - sends the entry's original id and content;
  - marks the same entry `sending`, so no second optimistic message appears;
  - is refused while any request runs (ref guard), and every other Send again button is disabled meanwhile.
- A 409 `duplicate_message` answer is taken as proof the original was stored: the newest messages are reloaded and the copy is shown once.
- Nothing is resent automatically.

## 6. Send again

| Original state | Send again |
| --- | --- |
| Not confirmed | Same id and content. On success: stored. On duplicate: reconciled. On another uncertain failure: still Not confirmed, same id. On a not-stored refusal: Not sent. |
| Not sent | Unchanged: same id and content |

## 7. Edit

- Offered **only** for `failed` (Not sent), as before; `takeBack` still refuses anything else.
- Editing still puts the text back in the composer, and sending it is a new submission with a new id.
- A Not confirmed message can never become a new submission.
- A stored message is never modified.

## 8. UI changes

`MessageStatus.tsx`: a Not confirmed message whose failure was a 5xx gets this text:

> **Not confirmed.** The service is temporarily unavailable, so we could not confirm that this
> message arrived. It may already have been saved. Sending it again will not create a second copy.

Other uncertain failures keep the existing text ("We could not confirm that this message arrived. It may already…").

No layout or style changed:
- There is still one `role="alert"` per settled pending message.
- Buttons are native and keyboard reachable.
- Send again is disabled while any send runs, and the entry being resent shows "Sending…" with no actions.
- No reply or processing state is shown for an unconfirmed message.

## 9. Tests

There are **43 new tests**. No assertion was removed or weakened.

**`errors.test.ts`, `classifySendFailure` (24 tests)**
- Unknown (14): 500 `internal_error`, 500 `turn_failed`, 502, 503, 504, timeout, connection reset, unknown client failure, non-`ApiError`, non-error value, 400, 408, 409 with an unknown code, HTTP error without a status.
- Not stored (9): 401, 403, 404, 413, 422, 429, 409 `turn_in_progress`, 409 `conflict`, invalid id.
- Stored (1): duplicate, with and without details.

**`ConversationChat.test.tsx` (19 tests)**

| Test | What it checks |
| --- | --- |
| 500 `internal_error`, 500 `turn_failed`, 502, 503, 504 (5) | Exactly one alert reading "Not confirmed" with the server text. No "Not sent", no Edit, Send again enabled. The text stays in place after the history. No reply bubble, no backend text, no automatic retry. |
| Unreadable answer, unexpected 4xx, 409 with an unknown code (3) | Not confirmed, no Edit |
| Send again after a 500 | Same id and content. While running: "Sending…", no buttons, no alert, still three bubbles. After success: shown once. |
| Send again failing again (502, then timeout) | Same id and content, still Not confirmed, no Edit |
| Timeout, then Send again | Same id |
| 500, then Send again answered with a duplicate | Same id; the stored copy shown once |
| Concurrency | With two unconfirmed messages, a double click on one sends once; the other's Send again is disabled and clicking it sends nothing; it re-enables afterwards |
| Not stored: 422, 413, 429, 409 `conflict`, 409 `turn_in_progress`, 403 (6) | "Not sent", Edit offered, Send again enabled |

**Existing tests adjusted.** Two existing tests used a 500 as their example of a *not stored*
failure, so they encoded the defect:
- "resends a failed message with the same client id, and never by itself";
- "puts a failed message back in the composer to edit, as a new submission".

Their trigger is now 409 `conflict`, which really is not stored. All their checks remain: Not
sent, same-id resend, no automatic retry, no backend text, Edit with a new id. Only the expected
reason text follows the new trigger: "The message could not be saved. Please try again." instead
of the 5xx text. The capabilities test "does not ask again for a send that failed for another
reason" (a send 500) passes **unchanged**.

**Mutation check.** With `classifySendFailure` changed back to the old behaviour (anything
unlisted counted as not stored), 29 tests fail. With the code restored, all pass.

## 10. Regression results

| Check | Result |
| --- | --- |
| Conversation tests | 7 files, 245 passed (202 before) |
| Full frontend suite | 24 files, **391 passed** (348 before) |
| TypeScript (`tsc -b`) | clean |
| oxlint | 0 warnings, 0 errors |
| Production build | built |

These existing tests still pass unchanged:
- assistant disabled (no reply, notice);
- successful send;
- duplicate on first send and after a network failure;
- timeout and network failure;
- 401 (session ended), 403 (access denied, capabilities refresh), 404 (conversation gone);
- 409 `turn_in_progress`;
- 429 with `Retry-After`;
- draft editing;
- conversation switching;
- restoration after reload.

All results are from mocked frontend tests. **No real backend was used.** The `500 turn_failed`
case only occurs with the assistant enabled, which was not done.

## 11. Known limitations

- **Memory only.** A Not confirmed message is lost on page reload or when leaving the conversation (as all pending state is). If it was stored, it appears in the history on return.
- **Conservative for unlisted errors.** A refusal that does store nothing but is not in the list (for example a proxy's 400) now shows Not confirmed with Send again only, without Edit. The text stays visible to copy. Wrongly showing "Not sent" is the worse error.
- **The list follows the backend at `d4ac0f4`.** A new backend refusal code that is safe to edit would need adding to `classifySendFailure`; until then it shows as Not confirmed (safe).
- **Turn retry and cancel are unchanged.** A 5xx on Retry still shows an action error without reading the turn again. Pressing Retry again is safe, because the backend's `attempt_count` check answers a repeat with 409 and the frontend then reads the turn. This was outside this step's scope (message delivery).
- **Not verified against a real backend** with the assistant enabled (Step 5.7, F3).
