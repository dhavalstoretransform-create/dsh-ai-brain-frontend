# Phase 1.3 Step 5.3 — Turn State Restoration After Reload

Status: implemented on `main` (uncommitted at time of writing), base commit `b615a9a`.
Scope: restoring the latest turn's state when a conversation opens: after a browser reload, after
reopening it, after switching conversations, and after returning from elsewhere. Capabilities
(Step 5.4) are out of scope.

Brief discrepancy: the brief gives the starting commit as `feaa7c0` with Step 5.2 uncommitted. Step 5.2
was committed and pushed as `b615a9a` before this step began, and this step starts from there.

Backend reference: `docs/CONVERSATION_API_CONTRACT.md` ("Latest turn"), backend branch
`phase-1.2-conversation-intelligence` at `4ef49c2`.

## 1. Files

| File | Change |
| --- | --- |
| `src/features/conversations/api.ts` | New `getLatestTurn()`, with response validation. |
| `src/features/conversations/hooks/useTurns.ts` | New `restore()` and `restoreState`. Generations now come from one counter shared by all turns. |
| `src/features/conversations/pages/ConversationDetailPage.tsx` | Calls `restore()` when the history becomes ready, and renders `RestoreNotice`. |
| `src/features/conversations/components/MessageStatus.tsx` | New `RestoreNotice`: a screen-reader status while loading, and an alert with "Try again" on failure. |
| `src/features/conversations/components/MessageList.tsx` | Retry is offered only under the newest stored message. |
| `src/features/conversations/errors.ts` | New `describeRestoreError()`. |
| `src/features/conversations/hooks/useConversation.ts` | Doc comment only. |
| `src/features/conversations/api.test.ts` | 14 new tests. |
| `src/features/conversations/pages/ConversationRestore.test.tsx` | **New**, 25 tests. |
| `ConversationChat.test.tsx`, `ConversationTurns.test.tsx`, `ConversationsPage.test.tsx` | Mock `getLatestTurn` to return `null`. No assertions changed. |

## 2. API integration

```ts
getLatestTurn(conversationId, signal?): Promise<TurnState | null>
// GET /api/v1/conversations/{conversation_id}/turns/latest
```

- The backend answers `{turn, assistant_message}`. A response of `{turn: null, assistant_message: null}` maps to `null`: no message has a turn. This is **not** an error and **not** a missing conversation.
- The id is validated as a UUID before a path is built, as for every call.
- **Response validation.** The answer decides which actions the screen offers, so it is checked before use. Any of the following is refused with `ApiError` code `invalid_response`:
  - a body that is not an object;
  - a missing `turn` field;
  - a turn without string ids, or with an unknown `status` or non-numeric fields;
  - a turn belonging to another conversation;
  - a reply without a turn, or on a turn that is not `completed`;
  - a reply whose id is not the turn's `assistant_message_id`;
  - a reply that is not an assistant message.
- No properties beyond the contract are read or invented.

## 3. Restoration lifecycle

1. `useConversation` loads the conversation and then its newest message page.
2. When its status becomes `ready`, the page calls `turns.restore()`.
3. `restore()` calls `getLatestTurn`.
4. The result is reconciled (section 4) and recorded in `useTurns` under its user message.
5. `MessageList` renders the state with the existing Step 5.2 components, and Retry, Cancel and Check again work unchanged.

All states are supported:

| State | Shown |
| --- | --- |
| no turn | nothing |
| pending | "Waiting for the reply to start." |
| processing | "Preparing a reply…" |
| completed | the stored reply |
| failed | the explanation |
| cancelled | the cancelled text |

When restoration runs:
- A new screen mounts: on open, on return, on a browser reload, or on a switch to another conversation. `ConversationScreen` is keyed by id, so each gets a new tracker.
- A conversation reload: `view.status` passes through `loading` back to `ready`.
- The user presses "Try again" after a failure.

It is **not** repeated otherwise: there is no polling and no timer.

The messages appear as soon as the history loads. The turn state follows when the latest-turn call answers. In the meantime a screen-reader status says "Checking the latest reply".

## 4. Message-to-turn association

The backend returns the turn of the **highest-numbered user message that has a turn**. Messages sent
while replies were off have no turn, so the latest turn can answer an older message.

- Turns are stored by `turn.userMessageId` (Step 5.2). `MessageList` shows a turn under a user message only when the ids are equal. The restored turn is never attached to the newest message unless it really answers the newest message.
- If the turn's message is on an earlier, unloaded page, nothing is shown. If the user loads earlier messages, the status then appears under the right message.
- If the newest message has no turn, it shows no status line.
- History order is untouched. A completed turn's reply is merged into the history by id, so a reply already on the page is never duplicated.
- **Retry placement.** The backend retries only the reply to the newest message: `turn_not_latest` when `user_sequence != next_sequence - 1`. Retry is therefore offered only when the turn's message is the last stored message. A restored failed turn on an older message shows its explanation without Retry. The backend still decides; this only avoids offering an action that will be refused.

## 5. State reconciliation and navigation safety

- **One generation counter.** Every read, action, tracked send result and restore draws its token from one counter. A restore's turn is unknown until it answers, so the restore is applied only if nothing touched that turn after the restore started. A send result or retry that lands first always wins.
- **Newest restore wins.** Each restore takes a new token; an earlier, slower restore is dropped.
- **Unmount and navigation.** The tracker's AbortController is aborted on unmount, and `isCurrent` and the restore check both require a live controller. An answer from a previous conversation can never update the current one: it reaches only its own unmounted tracker, which ignores it.
- **Duplicate requests.** One restore per open. In development React StrictMode may run the effect twice; the first request is then aborted and ignored.
- No new state library and no shared cache. The reply is merged through the existing `addMessages`.

## 6. Error handling

All text is frontend-written (`describeRestoreError`). A restore failure never hides the messages,
and it is never shown as a missing conversation.

| Failure | Shown | Try again |
| --- | --- | --- |
| 500 / unknown | "The status of the latest reply could not be loaded. Please try again." | yes |
| Network / timeout | "… Check your connection and try again." | yes |
| 429 | "… Too many requests: please wait N seconds / a minute and try again." | yes |
| 401 (after the client's one refresh attempt) | "Your session has ended. Please sign in again." | no |
| 403 | "Your account cannot use conversations." | yes |
| Invalid response | "… Please try again." | yes |
| 404 | The conversation is reloaded and shown as not found (deleted, expired or another user's) | — |

The notice is an `role="alert"` block between the history and the composer.

## 7. Tests

`ConversationRestore.test.tsx` (25) and `api.test.ts` (14 new):

| # | Requirement | Test(s) |
| --- | --- | --- |
| 1 | No turns | shows nothing extra, and asks once |
| 2 | Completed | restores the reply, shown once |
| 3 | Failed | explanation and Retry |
| 4 | Cancelled | cancelled text, no actions |
| 5 | Processing | Cancel and Check again, no polling |
| 6 | Pending | waiting text |
| 7 | Association | turn only under the message it names |
| 8 | Latest turn answers an older message | shown under that message, without Retry; order untouched |
| 9 | Newest message has no turn | nothing shown, including when the turn's message is not loaded |
| 10 | Reload | unmount, render again: same state restored |
| 11 | Switching | A → B → A, each restored from its own call |
| 12 | Stale after navigation | A's late answer, after moving to B, is dropped (request aborted); a slow restore does not overwrite a send; answers after unmount are ignored; the newest of two restores wins |
| 13 | API failure | 500 with Try again; network, 429 ±`Retry-After`, 401, 403; 404 treated as a missing conversation |
| 14 | Invalid response | 10 malformed shapes refused in `api.test.ts`; `invalid_response` explained in the page test |
| 15 | Retry after restore | same turn retried, reply shown, no new message |
| 16 | Cancel after restore | cancelled text, Cancel gone |

The two state guards were checked by temporarily disabling each one. The send-overwrite test and the
after-unmount test each fail without their guard.

Results at the time of writing:
- Conversation tests: 6 files, 152 passed.
- Full suite: 23 files, 298 passed.
- `tsc -b`: clean.
- oxlint: 0 warnings, 0 errors.
- `vite build`: OK.

All tests use mocked APIs. **Real backend integration has not been verified.**

## 8. Known limitations

- Only the **latest** turn is restored. The state of older turns, for example an earlier failed reply under an older message, is not restored. It also matters little: only the newest reply can be retried.
- A `processing` turn whose request died still reads `processing`, because the backend's latest-turn read does not recover it. The user can cancel it or check again.
- "Replies not available" is still inferred from a send result or an `assistant_disabled` refusal, so after a reload the note is not shown until the next send. Step 5.4 replaces this with capabilities.
- The turn state appears shortly after the messages, not at the same moment.
- The assistant is disabled in every environment used, so a turn other than "none" has not been restored against a real backend.

## 9. Remaining work for Step 5.4

- Call `GET /api/v1/conversations/capabilities` (`{assistant_replies, message_max_chars}`) when the screen opens.
- Show the "replies not available" note from capabilities, not from inference.
- Hide Retry when replies are off.
- Use `message_max_chars` for the composer's limit instead of the fixed 4000.
