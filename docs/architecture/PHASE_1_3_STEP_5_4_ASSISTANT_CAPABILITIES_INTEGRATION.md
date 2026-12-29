# Phase 1.3 Step 5.4 — Assistant Capabilities Integration

Status: implemented on `main` (uncommitted at time of writing), base commit `680a89f`.
Scope: read the backend's conversation capabilities, use them to say whether assistant replies are
available before the first send, and take the message length limit from them. No LLM work: the
assistant stays disabled (`CONVERSATION_ASSISTANT_ENABLED=false`).

Backend reference: `GET /api/v1/conversations/capabilities` (backend B3, `4ef49c2`,
`app/api/v1/endpoints/conversations.py`; schema `ConversationCapabilities`).

## 1. Files

| File | Change |
| --- | --- |
| `src/features/conversations/types.ts` | Adds `ConversationCapabilities { assistantReplies, messageMaxChars }`. |
| `src/features/conversations/api.ts` | Adds `getCapabilities()` with validation. `MESSAGE_MAX_CHARS` becomes `FALLBACK_MESSAGE_MAX_CHARS`, used only while capabilities are unknown. |
| `src/features/conversations/hooks/useCapabilities.ts` | **New.** Holds one answer for the conversations area, with `refresh()`. |
| `src/features/conversations/components/CapabilitiesNotice.tsx` | **New.** Shows the unavailable note, the loading status, or the failure alert with Try again. |
| `src/features/conversations/context.ts`, `pages/ConversationsPage.tsx` | The layout loads capabilities once and passes them through the outlet context. |
| `src/features/conversations/pages/ConversationDetailPage.tsx` | Shows the notice, passes the limit to the composer, and refreshes capabilities when a send or retry disagrees with them. |
| `src/features/conversations/draft.ts`, `components/MessageComposer.tsx` | `checkDraft(draft, maxChars)`. The counter and the too-long text use `maxChars`. |
| `src/features/conversations/components/MessageList.tsx` | `repliesNoticeShown` keeps the old end-of-list note from repeating the capabilities notice. |
| `src/features/conversations/errors.ts` | Adds `describeCapabilitiesError()`. |
| `api.test.ts` | 15 new tests. |
| `pages/ConversationCapabilities.test.tsx` | **New**, 26 tests. |
| Existing page tests (4 files) | Default mock of `getCapabilities`: replies on, limit 4000. In `ConversationChat.test.tsx`, `api.MESSAGE_MAX_CHARS` is replaced by `4000`. No assertions changed. |

## 2. Capabilities API contract

```
GET /api/v1/conversations/capabilities          (permission conversations.use)
200 {"assistant_replies": false, "message_max_chars": 4000}
Cache-Control: no-store
```

- `assistant_replies` comes from `CONVERSATION_ASSISTANT_ENABLED`. It says whether a sent message gets a turn at all.
- `message_max_chars` comes from `CONVERSATION_MESSAGE_MAX_CHARS` (backend range 1–20000). It is the same setting the send endpoint enforces.
- Product facts only: no setting names, no other configuration.

`getCapabilities(signal?)` returns `{assistantReplies, messageMaxChars}`. The answer is validated before use. Any of the following is refused with `ApiError` code `invalid_response`, so a malformed answer can never claim replies are on or widen the limit:
- a body that is not an object;
- a non-boolean `assistant_replies`;
- a `message_max_chars` that is not a positive safe integer.

The call goes through the existing `apiClient`, so it gets the bearer token and the one refresh on a 401.

## 3. Assistant availability

There are three distinct states, from `useCapabilities().availability`:

| State | Shown under the conversation header |
| --- | --- |
| `unavailable` (backend says off) | Note: "Conversation messaging is available, but assistant replies are currently unavailable." |
| `available` (backend says on) | Nothing. A reply is still not promised: the send result and turn status decide. |
| `unknown`, loading | A screen-reader status: "Checking whether assistant replies are available". |
| `unknown`, failed | An alert with Try again (section 5). Never presented as available. |

- The note appears **as soon as a conversation opens**, before any message is sent: in a new conversation, in a reopened one, and after a browser reload.
- Sending stays available. No processing indicator, fake reply or simulated typing is shown.
- Retry is hidden while replies are off.
- The Step 4 end-of-list note ("Your messages are saved. Replies are not available at the moment.") is still shown when a **send result** says replies are off and capabilities do not already say so. The backend's send answer stays authoritative.

## 4. Dynamic message length

- The composer's counter, its too-long message ("This message is N characters too long. The limit is L."), the red frame and `aria-invalid`, and the disabled Send button all use `capabilities.maxChars`.
- Length is counted on the trimmed text, as the backend does.
- An over-limit draft cannot be sent: the button is disabled and Enter is ignored.
- The control-character check is unchanged.
- One limit for every conversation screen: it comes from the layout-level hook. No other hard-coded limit remains in the feature; `FALLBACK_MESSAGE_MAX_CHARS` is referenced only by `useCapabilities`.
- When capabilities arrive, a draft that is already typed is checked again at once against the backend's limit.

**Fallback.** While capabilities are loading or could not be loaded, the limit is
`FALLBACK_MESSAGE_MAX_CHARS = 4000`, the backend's default.
- Messaging is not blocked while unknown.
- Once capabilities are known, their limit is used, whether higher or lower. The frontend never uses a limit above one the backend has reported.
- If the deployment's real limit is lower than 4000 and capabilities are unavailable, a message between the two limits is refused by the backend with 422 `validation_error`. The Step 4 handling shows "This message cannot be sent. Check its length and try again." and keeps the text.

## 5. Loading and error handling

All text is frontend-written. Raw backend messages are never shown. A failure never implies that
replies are on, and never blocks sending.

| Case | Shown | Try again |
| --- | --- | --- |
| Loading | sr-only status | — |
| Network / timeout | "We could not check whether assistant replies are available. Check your connection. You can still send messages." | yes |
| 500 / other | "We could not check whether assistant replies are available. You can still send messages." | yes |
| Invalid response | same as 500 | yes |
| 401 (after the client's refresh attempt) | "Your session has ended. Please sign in again." | no |
| 403 | "Your account cannot use conversations." | yes |

A failed **background** refresh keeps the last known answer and shows nothing new.

## 6. Caching strategy

The app has no query or caching library, and none was added. Capabilities are application-level,
so `useCapabilities` is mounted once in the conversations layout (`ConversationsPage`) and shared
with every conversation screen through the outlet context.

| Event | Request? |
| --- | --- |
| Opening, switching, returning to a conversation, or creating one (within the area) | No: one answer is reused |
| Entering the conversations area (first visit, after sign-in, after a browser reload) | Yes |
| The signed-in user changes | Yes. The previous user's answer is discarded at once, before render. |
| "Try again" after a failure | Yes |
| A send or retry disagrees with capabilities: a turn while they say off, no turn while they say on, or `assistant_disabled` on retry while they say on | Yes, once, because the backend configuration has probably changed |
| Anything else | No. No polling and no timers. |

`refresh()` is ignored while a request is running. Answers after unmount, or from a superseded
request, are dropped, and their requests are aborted.

## 7. Security

- The backend remains the source of truth. Capabilities grant nothing: they never show or hide a permission-gated action on their own, and every call is still authorized by the backend (`conversations.use`, ownership).
- "Replies available" is not treated as authority for any operation. The send result and turn status outrank it.
- No environment variable names or other configuration are shown. Tests assert that no `CONVERSATION_*` name, wire field name or raw backend text appears.
- No message content is logged.

## 8. Tests

`ConversationCapabilities.test.tsx` (26) and `api.test.ts` (15 new):

| # | Requirement | Test(s) |
| --- | --- | --- |
| 1 | Endpoint success | `api.test.ts`: reads and maps (replies off and on) |
| 2 | Replies on | no notice; a send without a turn still shows the send-result note |
| 3 | Replies off | notice on open, before any send, without a duplicate note |
| 4 | Backend limit | counter against a limit of 100 |
| 5 | Dynamic counter | appears above 90 % of the backend limit |
| 6 | Dynamic validation | too-long text, `aria-invalid`, trimmed counting, control characters kept, a typed draft re-checked when capabilities arrive |
| 7 | Over-limit blocked | Send disabled and Enter ignored; a 6000 limit allows 5000 characters; the fallback still blocks 4001 |
| 8 | Loading | status announced; no claim about replies; composer usable |
| 9 | Network failure | alert, sending still possible, Try again recovers |
| 10 | Unauthorized | 401 session text without Try again; 403 text |
| 11 | Invalid response | 12 malformed shapes refused (`api.test.ts`); generic text in the page |
| 12 | Reload | the notice is restored after unmount and a new render |
| 13 | New conversation | "Start a conversation" opens it with the notice; one capabilities request |
| 14 | No fake reply | sending while off adds no assistant message and no processing state |
| 15 | Submission while off | `sendMessage` called normally; composer stays enabled |
| 16 | Caching and refresh | one request across A → B → index → A; refresh on a turn while off and on no turn while on; no refresh when they agree; hook: unknown, available and fallback states, in-flight dedupe, a failed refresh keeps the answer, a user change refetches, answers after unmount are ignored |

Results at the time of writing:
- Conversation tests: 7 files, 193 passed.
- Full suite: 24 files, 339 passed.
- `tsc -b`: clean.
- oxlint: 0 warnings, 0 errors.
- `vite build`: OK.

All tests use mocked APIs. **Real backend integration has not been verified.**

## 9. Known limitations

- A configuration change on the backend is noticed only on the next entry to the conversations area, or when a send or retry contradicts the cached answer. There is no push or poll.
- The fallback limit (4000) can be higher than a lower configured limit while capabilities are unavailable. The backend's 422 then catches it (section 4).
- Length is counted in UTF-16 code units (`String.length`), the backend in code points (Python `len`). Characters outside the Basic Multilingual Plane, such as most emoji, count as 2 in the frontend. This is stricter than the backend, never looser. It is unchanged from Step 4.
- The index page (no conversation selected) does not show the notice. It appears once a conversation is open, which is before any message can be sent.

## 10. Remaining work for Step 5.5

To be defined by the Step 5.5 brief. Likely candidates from the audits so far:
- an end-to-end check against a local backend on `phase-1.2-conversation-intelligence` with migrations 0010–0012 applied, which needs approval for the local dev DB;
- consolidating the in-session "replies unavailable" inference now that capabilities exist;
- a decision on showing assistant availability outside a conversation, for example on the index page.
