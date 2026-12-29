# Phase 1.3 — Step 4: Chat interface and message handling

Status: implemented, not committed. Builds on Step 2 (API layer) and Step 3 (conversation management UI).

The conversation page (`/conversations/:conversationId`) now shows the message history and a composer. A user can send messages. Sending is safe against double submission and lost answers. Every backend refusal is explained in frontend-written text. While the backend assistant is switched off, the page says so and never shows a made-up reply.

Out of scope (Step 5 or later): turn polling, streaming, turn retry or cancel, agent selection, typing indicators.

## 1. Components

All files are under `src/features/conversations/`.

| File | Role |
| --- | --- |
| `components/MessageList.tsx` | The scrolling history. Shows stored messages in `sequenceNumber` order, then this session's unconfirmed messages. Holds "Load earlier messages", the empty state and the "replies are not available" note. Owns scroll position. |
| `components/MessageBubble.tsx` | `BubbleFrame`: an `<li>` holding an `<article>` labelled "You" or "Assistant", with `muted` (sending) and `flagged` (not stored, or not known to be) styles. `MessageBubble`: a stored message. User text is plain text; assistant text goes through `SafeMarkdown`. Shows the time and an optional note. |
| `components/MessageStatus.tsx` | `MessageStatus`: the "Sending…", "Not confirmed." or "Not sent." line. `PendingMessageBubble`: an unconfirmed message with **Send again** (always) and **Edit** (only when it was definitely not stored). |
| `components/MessageComposer.tsx` | `MessageInput`: a labelled auto-growing textarea, a send button, inline validation and a character counter. `MessageComposer`: checks the draft and hands the trimmed text to the page. |
| `draft.ts` | `checkDraft(draft)` mirrors the backend rules: at most 4,000 characters after trimming, and no control characters other than tab, LF and CR. The backend still has the final word. |
| `hooks/useMessageSender.ts` | The submission lifecycle (section 2): pending messages, client IDs, resend, take back. |
| `hooks/useConversation.ts` | From Step 3, plus `addMessages` (merge stored messages, update count and last activity) and `refreshLatest` (reload the newest page after a duplicate). |
| `pages/ConversationDetailPage.tsx` | Renders `ConversationScreen key={conversationId}`, so the draft and pending messages never carry over to another conversation. Wires together the list, the composer, the sender and the delete dialog. |

`components/MessageHistory.tsx`, Step 3's read-only history, has been removed and replaced by `MessageList`.

## 2. Submission lifecycle

```
submit ──► pending: sending ──► 201 stored ───────────────► removed from pending, shown as stored
                    │
                    ├─► network error / timeout ──────────► pending: unknown   (Send again, same id)
                    ├─► 409 duplicate_message ─► reload ──► removed, stored copy shown
                    │                            └ reload fails ► pending: unknown
                    ├─► 404 ──────────────────────────────► conversation "not found" state, dropped from list
                    └─► any other answer (401/403/409/422/429/5xx) ► pending: failed (Send again, Edit)
```

- **Submit.** Valid text becomes a pending message with a new client ID. The draft is cleared and the textarea keeps focus.
- **One at a time.** While a request is in flight, the send button is disabled. A synchronous ref guard (`inFlight`) also rejects a second submission before React re-renders, so a double click, a held Enter, or a click plus Enter sends exactly one request. The user can keep typing the next message.
- **Never automatic.** Nothing is retried without the user pressing **Send again**.
- **Unmount.** If the user leaves the page, answers that arrive afterwards are ignored.

## 3. Client message ID handling

- `newClientMessageId()` (`crypto.randomUUID`) runs once per logical submission, when the user sends new text.
- **Send again** reuses that message's original ID and content. The backend stores a given client ID once, so a resend after a lost answer cannot create a second copy.
- **Edit** is offered only for `failed` (the backend answered and did not store it). It removes the pending message and puts its text back in the composer. If the draft already has text, the old text goes first, separated by a blank line. Sending it again is a new submission with a new ID.
- **Edit is not offered for `unknown`.** The original might already be stored, and an edited copy under a new ID would store a second, different message.
- **Request body.** Only `content` and `client_message_id` are sent. No user ID, role or conversation metadata.

## 4. Error handling

All text is written by the frontend (`describeConversationError`). Backend `message` fields, request IDs, turn IDs and attempt counts are never shown.

| Answer | What the user sees | Message kept? | Actions |
| --- | --- | --- | --- |
| 401 (after the API client's one refresh attempt failed) | "Your session has ended. Please sign in again." The API client also emits `expired`, and `ProtectedRoute` sends the user to `/login`. | Until the redirect | — |
| 403 | "Your account cannot use conversations." | Yes, failed | Send again, Edit |
| 404 | The Step 3 "Conversation not found" state. The conversation is removed from the sidebar. | No (the conversation is gone) | Back to conversations |
| 409 `duplicate_message` | Nothing alarming: the newest page is reloaded and the stored copy replaces the pending one | Shown as stored | — |
| 409 `turn_in_progress` | "A reply to an earlier message is still being prepared." | Yes, failed | Send again, Edit |
| 409 other codes | Their frontend text, or the generic conflict text | Yes, failed | Send again, Edit |
| 422 | "This message cannot be sent. Check its length and try again." (content field), or the generic validation text | Yes, failed | Send again, Edit |
| 429 | "You are sending messages too quickly. Please wait N seconds…" when `Retry-After` is readable, otherwise "…wait a minute…" | Yes, failed | Send again, Edit |
| 5xx | "The service is temporarily unavailable. Please try again shortly." | Yes, failed | Send again, Edit |
| Timeout (90 s) / network | See section 5 | Yes, unknown | Send again |

A settled status uses `role="alert"`, so screen readers announce it. "Sending…" is not announced.

## 5. Unknown outcome

A timeout or network failure means the request may or may not have reached the backend. The message and its client ID are kept, and the bubble reads:

> **Not confirmed.** We could not confirm that this message arrived. It may already have been saved. Sending it again will not create a second copy.

**Send again** resends with the same ID. Either the backend stores it now (201), or it reports `duplicate_message` (409) and the page reloads the newest messages to show the copy stored the first time. If that reload also fails, the message stays "Not confirmed".

## 6. Assistant-disabled behaviour

With `CONVERSATION_ASSISTANT_ENABLED=false`, the backend answers 201 with `turn: null` and `assistant_message: null`. The page then:

- shows the stored user message and nothing else in its place (no reply bubble, no "thinking" or typing state, no processing status);
- adds one quiet note below the history: "Your messages are saved. Replies are not available at the moment."

If a turn comes back `failed` or `cancelled` without a reply, a frontend-written note appears under that user message (`describeTurnOutcome`, for example "The reply took too long to prepare."). Turn error codes are never shown.

## 7. Pagination

- History is offset-paged and oldest first on the backend. The page opens on the **last** page (`lastMessagePage(messageCount, 50)`), so the newest messages show first.
- **Load earlier messages** fetches the page before the lowest loaded one. Results are merged by message ID and sorted by `sequenceNumber`, so overlaps (for example after a message was stored in between) never show twice.
- A failed earlier-page load shows an inline error under the button and keeps the history. The button stays available.
- New messages are merged the same way. `refreshLatest` reloads the newest page; if that page no longer joins up with what is loaded, it resets to the newest page.

**Scroll.** `MessageList` takes a layout-effect snapshot of the first and last item keys, `scrollHeight` and `scrollTop`:

- On first render it scrolls to the bottom.
- When earlier messages are added above, it keeps the reader's place (`scrollTop += heightAdded`).
- When a new last item appears (a sent or pending message), it scrolls to the bottom.

## 8. Accessibility

- The history is `role="log"` with `aria-label="Messages"`. Each message is an `<article>` labelled with its sender. Times are `<time dateTime>`.
- The textarea has a visible-to-screen-readers label ("Message"), `aria-invalid` when the draft cannot be sent, and `aria-describedby` pointing to the problem text or the keyboard hint.
- Enter sends and Shift+Enter adds a line. Enter during IME composition (`isComposing`) is left to the input method.
- The send button has an accessible name ("Send message") and a 44 px target.
- Status is never colour alone: the words "Not sent." and "Not confirmed." are always present. Problems use `role="alert"`.
- Focus stays in, or returns to, the textarea after sending and after **Edit**.

## 9. Security

- **Authorization stays on the backend.** The route guard (`conversations.use`) only hides the screen; the backend enforces the permission and ownership on every call. A missing or foreign conversation is a 404, which looks identical to a deleted one.
- **Only safe IDs are sent.** Conversation IDs are UUID-validated (`idSegment`) before any request; a malformed ID never reaches the network. No client-supplied user ID is ever sent.
- **Safe rendering.** User text is rendered as plain text and never parsed. Assistant text goes through `SafeMarkdown`: no raw HTML, and unsafe URLs such as `javascript:` are not rendered as links.
- **No backend wording.** Backend error messages, request IDs, turn IDs and attempt counts are never displayed. Tests check this with a sentinel `BACKEND SECRET TEXT`.
- **Nothing stored or logged locally.** Message content is not logged. Drafts and pending messages live in React state only: not in `localStorage`, `sessionStorage` or the URL.

## 10. Test results

New file: `src/features/conversations/pages/ConversationChat.test.tsx` (26 tests). The router, `AuthProvider` and pages are real; the conversation API calls are mocked.

| # | Required test | Covered by |
| --- | --- | --- |
| 1 | Message list rendering | "renders stored messages, the user's as plain text and replies as safe Markdown" |
| 2 | Chronological order | "shows messages in sequence order whatever order they arrive in"; pagination test |
| 3 | Empty history | "shows an empty history with the composer ready" |
| 4 | Input validation | "refuses blank, oversized and control-character messages without a request"; "starts a new line with Shift+Enter" |
| 5 | Successful send | "shows the message as sending, then as stored with its reply" |
| 6 | Double-click prevention | "sends once however often Send is clicked or Enter pressed" |
| 7 | Stable client message ID | "gives each new message its own client id and sends nothing else"; resend tests |
| 8 | Retry with same ID | "resends a failed message with the same client id, and never by itself" |
| 9 | Timeout | "keeps the message and its id after a timeout, explains, and does not retry or offer edit" |
| 10 | Unknown outcome | "resends after a network failure with the same id and shows the stored copy once"; "stays unconfirmed if the stored copy cannot be loaded" |
| 11 | Rate limit | "explains a rate limit with the wait from Retry-After, keeping the message" |
| 12 | Duplicate conflict | "treats a duplicate on first send as already stored…"; the unknown-outcome resend test |
| 13 | Active-turn conflict | "explains that a reply is still being prepared (active turn)…" |
| 14 | Assistant disabled | "shows the stored message with no reply, no fake reply and no typing indicator"; "notes a turn that failed" |
| 15 | Older-message pagination | "loads earlier pages on request, without duplicates, in order"; "keeps an earlier-messages failure inline" |
| 16 | Scroll preservation | "opens at the newest message, keeps the reader's place when earlier ones load, and follows new ones" (jsdom has no layout, so the test simulates 100 px per bubble) |
| 17 | Session expiration | "shows a session that has ended, without the backend text" |
| 18 | Unauthorized access | "shows access denied when the backend refuses the user (403)"; "never shows the chat, or sends, without the conversations permission" |

Also covered: a 422 validation error, a 404 at send time, and **Edit** as a new submission.

Step 3's `ConversationsPage.test.tsx` was updated for the new view: the history is now `role="log"`, the empty text changed, and the "Sending messages is not available yet" footer became the composer.

Results on 2026-12-28 (frontend `main` at `acb2208` plus uncommitted Steps 3–4):

| Check | Command | Result |
| --- | --- | --- |
| Conversation tests | `npx vitest run src/features/conversations` | 4 files, 85 tests passed |
| Full suite | `npx vitest run` | 21 files, 231 tests passed |
| Typecheck | `npx tsc -b` | exit 0, no errors |
| Lint | `npx oxlint` (the project uses oxlint, not ESLint) | 0 warnings, 0 errors (88 files, 117 rules) |
| Build | `npm run build` | OK. Main chunk 407.65 kB; lazy `ConversationDetailPage` chunk 136.83 kB; no size warning |

**Visual check (not integration).** A Playwright script logged in against the local backend (`main`) and mocked the conversation endpoints, because `main` has no conversation API. It confirmed the layout of the stored, rate-limited, unconfirmed and too-long states on desktop (1440 px) and mobile (390 px).

## 11. Limitations

- **No real backend integration has been verified.** The running local backend is on `main`, which has no conversation endpoints and no `conversations.use` permission. Those exist on `phase-1.2-conversation-intelligence`, which was not run.
- **Pending messages are in memory only.** They are lost on reload, on leaving the conversation, and on session expiry, which redirects to `/login`. A message that was in fact stored appears in the history the next time it loads.
- **`Retry-After` is not readable cross-origin.** The backend's CORS does not expose the header (audit Q1), so a real 429 usually reads "wait a minute".
- **The assistant-disabled note only appears after a send.** It is shown after the first send that returns no turn, and only for the current visit. There is no backend flag to read beforehand (audit Q3).
- **Turn notes are not kept across reloads.** "The reply could not be prepared." disappears on reload, because there is no list-turns or latest-turn endpoint (audit Q2).
- **No turn follow-up or actions.** A turn returned as `pending` or `processing` is not followed, and there is no turn retry or cancel, and no link to the active turn on a `turn_in_progress` refusal.
- **One send at a time.** This matches the backend's one-active-turn rule, but a slow (up to 90 s) synchronous turn blocks the next send for that long once the assistant is enabled.
- **Scroll preservation is tested with simulated heights.** jsdom has no layout; the visual check covered appearance, not scrolling while loading.

## 12. Remaining work for Step 5

- Follow turns after sending: poll or fetch `GET …/turns/{id}` for `pending` or `processing`, with backoff, stopping on unmount and on a terminal status.
- Offer turn **Retry** (`retryTurn`, using the backend's `retryable` flag and the attempt count) and **Cancel**, with the 409 turn codes (`turn_state_changed`, `turn_not_retryable`, `turn_attempts_exhausted`, `turn_not_latest`) explained.
- A "preparing a reply" state driven only by real turn status, never simulated.
- Resolve the backend questions: expose `Retry-After` in CORS (Q1); a latest-turn or list-turns endpoint (Q2); an assistant-enabled flag (Q3).
- Run the end-to-end flow against the backend's conversation branch, on local Docker Postgres only, once that branch and its migrations are approved for local use.
