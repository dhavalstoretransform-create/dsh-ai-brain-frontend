# Phase 1.3 Step 5.7 — Complete Frontend and Backend Integration Audit

Date: 2026-12-29. **Audit only.** No code, test, existing document, database, server or setting was
changed. This report is the only new file.

**Brief status:** the brief (titled "Phase 1.3 – Step 6") was cut off in Phase B3, after "Message
length validation. Control…". Phases A and B1–B3 follow its wording. For the rest, this audit covers
the areas the brief's objective names (turn lifecycle, restoration, capabilities, authorization,
real backend integration) plus tests, security, documentation and readiness. Anything the missing
text asked for that is not here still needs to be done.

## 1. Verdict

| Area | Status |
| --- | --- |
| Frontend conversation feature, assistant **disabled** (the configuration in use) | Complete, tested and verified against a real backend (Step 5.5, re-checked in 5.6) |
| Frontend behaviour with the assistant **enabled** | Implemented and tested with mocks only; **never run against a real backend** (F3) |
| Backend conversation API used by the frontend | Complete on `phase-1.2-conversation-intelligence` (`d4ac0f4`); **backend `main` lacks it** (F2) |
| Open defects | 1 medium correctness issue (F1), 2 medium readiness gaps (F2, F3), 7 low, 3 informational |

**Phase 1.3 is functionally complete for the disabled-assistant scope.** Before the next phase:
- fix F1 (a small frontend change);
- decide F2 (which backend branch the frontend is deployed against);
- decide whether F3 (an isolated enabled-mode integration run) is needed.

## 2. Phase A: repositories and commits

| Repository | Branch | HEAD | Upstream | Ahead / behind | Working tree |
| --- | --- | --- | --- | --- | --- |
| Frontend `DSH-AI-BRAIN-FRONTEND` | `main` | `9e659b1` | `origin/main` | 0 / 0 | clean |
| Backend worktree `DSH-AI-BRAIN-BACKEND-phase0` | `phase-1.2-conversation-intelligence` | `d4ac0f4` | `origin/phase-1.2-conversation-intelligence` | 0 / 0 | clean |
| Backend main checkout `DSH-AI-BRAIN-BACKEND` | `main` | `754eaef` | `origin/main` | 0 / 0 | clean |

- The reported commits are still the latest. There is no unexpected uncommitted work.
- The only command that touched anything was `git fetch`, which updated the remote-tracking refs.

**Frontend steps**

| Step | Commit |
| --- | --- |
| 1 audit and 2 typed conversation API | `acb2208` (one commit; there is no separate Step 2 document) |
| 3 management UI and 4 chat interface | `2f31255` |
| 5.1 backend turn lifecycle contract audit | `feaa7c0` |
| 5.2 turn lifecycle integration | `b615a9a` |
| 5.3 turn state restoration | `680a89f` |
| 5.4 capabilities integration | `8749a64` |
| 5.5 real backend integration | `d52697a` |
| 5.6 remediation | `9e659b1` |

**Backend.** One statement in the brief is inaccurate. "The backend conversation implementation
remains on the feature branch" is only partly true:
- backend `main` is an ancestor of the feature branch;
- the feature branch is exactly two commits ahead;
- most of the conversation work is already on `main`.

| Item | Where | Commit |
| --- | --- | --- |
| Conversation foundation (migration 0011) | `main` | `1988cc4` |
| Turn lifecycle (migration 0012, turn service, message API wiring) | `main` | `9791f00`, `f3e1952`, `f34e9d5`, `09fe495` |
| Recovery (operator command; recovery on a new message) | `main` | `37d0c80`, `5b62353` |
| Production readiness remediation | `main` | `93e8aa8` |
| Deployment readiness audit | `main` | `645e413` |
| B1 `Retry-After` in CORS, B2 `GET …/turns/latest`, B3 `GET /conversations/capabilities`, B5 report | feature branch only | `4ef49c2` |
| Step 5.6 retry ownership check | feature branch only | `d4ac0f4` |

The two feature-only commits add no migration and no model change. The diff from `main` covers 12 files.

## 3. Phase B: frontend architecture

Files reviewed:
- `api.ts`, `types.ts`, `errors.ts`, `draft.ts`, `display.ts`, `context.ts`;
- the hooks `useConversation`, `useConversationList`, `useMessageSender`, `useTurns`, `useCapabilities`;
- the components `MessageList`, `MessageBubble`, `MessageStatus`, `MessageComposer`, `CapabilitiesNotice`, `ConversationSidebar`, `ConversationStates`, `DeleteConversationDialog`;
- the pages `ConversationsPage`, `ConversationIndexPage`, `ConversationDetailPage`;
- the shared services `api-client`, `api-error`, `api-paths`, `auth-token`, `auth-session` and `stream-client`, plus `SafeMarkdown`.

### B1. API layer

| Check | Result |
| --- | --- |
| Endpoints | All 11 backend routes are wrapped one to one: list, create, get and delete conversations; list and send messages; capabilities; latest turn; get, retry and cancel a turn. Paths and methods match the feature branch's router. There is no rename or update call, and the backend has no such route. |
| Typed contracts | Snake-case wire types are mapped to camelCase domain types. `getCapabilities` and `getLatestTurn` validate the response at runtime, including that the turn belongs to this conversation. The other calls trust the shape (F7). |
| UUID validation | Every id is checked with a UUID pattern and lower-cased before a path is built. Anything else is refused locally with `invalid_id` and shown as "not found"; no request is sent. |
| Error normalization | Every failure leaves `apiClient` as one `ApiError` (`network`, `timeout`, `http`, `cancelled` or `unknown`). All text the user sees is written by the frontend; the backend's `message` is never shown. |
| Authentication | The bearer token is held in memory only. A 401 refreshes the session once, shared across requests and serialized across tabs, then retries once; a send retried this way keeps its client id. The refresh cookie is HttpOnly and sent with the CSRF header. Nothing is stored in `localStorage` or `sessionStorage`. |
| Timeouts | 15 s by default. Send and retry wait 90 s (`TURN_REQUEST_TIMEOUT_MS`), above the backend's default 60 s turn deadline (F11). |
| `Retry-After` | Whole seconds or a strict HTTP-date; other values are ignored. The minimum is 1 s. It is readable cross-origin only with B1, which is on the feature branch only (F2). |
| Invalid responses | Validated calls refuse with `invalid_response`. Other calls would fail with a `TypeError` and show the generic text (F7). |
| Unnecessary requests | None found. Capabilities load once for the conversations area. Opening a conversation sends three requests: conversation, newest message page and latest turn. There is no polling; turns are read again only on request or once after an unknown or conflicting outcome. |

### B2. Conversation management

| Check | Result |
| --- | --- |
| Create | One at a time (ref guard). Added to the top of the list, then navigated to. Failures are shown inline in frontend words. |
| List | First page on mount, duplicates merged, `hasMore` from `total`. Loading, empty ("No conversations yet.") and error states exist. |
| Open | Keyed by id, so a different conversation starts from a clean state and never shows the previous one's content. A non-UUID id sends no request. |
| Delete | Needs confirmation; one request at a time. A 404 counts as "already deleted". The conversation is removed from the list and a notice is shown on the index page. |
| Pagination | Messages: the newest page first, earlier pages on request, scroll position kept. Conversations: page-number pagination over an activity-ordered list (F8). |
| Ownership errors | Another user's, expired, unknown and malformed ids are deliberately indistinguishable, and a not-found conversation is also removed from the sidebar. A 403 shows an access-denied state without retry; a 401 shows the session-ended text. |
| Mobile drawer | `SidebarLayout` shows the list as a drawer on small screens and closes it whenever the address changes. Covered by `SidebarLayout.test.tsx` and verified in the Step 5.5 browser run. |
| Sidebar freshness | Sending a message does not update the sidebar's order or "last activity" (F5). |

### B3. Message handling

| Check | Result |
| --- | --- |
| Stable client message ids | Each message gets `crypto.randomUUID()` when it is submitted, and every resend reuses it. |
| Duplicate-send protection | A ref guard allows one send at a time, and Send is disabled while a send is in flight; a double click or a held Enter sends once. A 409 `duplicate_message` reloads the newest messages and shows the stored copy and its turn. |
| Network timeout and unknown outcomes | Network errors and timeouts become `unknown` ("Not confirmed"). Only "Send again" is offered, with the same id; Edit is never offered for an unknown outcome. **Gap:** a 5xx after the backend stored the message is shown as "Not sent" (F1). |
| Manual resend | Manual only; nothing is retried automatically. |
| Draft preservation | The draft is kept while the conversation stays open. It is cleared on submit, and Edit puts a failed message back. Drafts are in memory only by design, so leaving the conversation discards the draft and any unconfirmed messages (F6). |
| Length validation | Uses the backend's limit from capabilities, or 4,000 while that is unknown, checked on the trimmed text. A counter appears near the limit, and the backend still decides. **Gap:** length is counted in UTF-16 code units, the backend in code points (F4). |
| Control characters | Matches the backend's set: C0 controls and DEL, except tab, LF and CR. The frontend checks the untrimmed draft, so it is slightly stricter than the backend, which never makes it more permissive. |
| Rendering | User text is shown as plain text. Assistant text goes through `SafeMarkdown`: no raw HTML, http(s) links only, no images, a fixed set of elements. No ids, attempt counts or tokens are shown. |

### B4. Turn lifecycle and restoration

Turns are stored by `userMessageId`, so a turn is shown only under the message it answers.

**Request handling**
- One action runs per turn at a time.
- Generation tokens stop a late response from overwriting newer state.
- Responses that arrive after unmount are dropped.

**Actions offered**, always from the backend's own fields:
- Retry: only for a failed, `retryable` turn under the newest stored message, and only while replies are not known to be off.
- Cancel and "Check again": only while the turn is in flight.

**Restoration**
- `GET …/turns/latest` is called once per load, and again only on "Try again".
- No turn means nothing to show.
- A 404 treats the conversation as gone.

All of this is covered by mocked tests (`ConversationTurns`, `ConversationRestore`). With the assistant disabled, no turn can exist on the real backend, so the enabled-mode flows were never integrated (F3).

### B5. Capabilities

- Loaded once per conversations area, and again for a different user.
- `unknown` is never shown as available.
- The fallback limit applies only while capabilities are unknown.
- A send result that contradicts capabilities triggers one refresh.
- Since 5.6, a 403 on a send or turn action also triggers a refresh, and a 401 or 403 refresh failure drops the old answer.
- No polling.

### B6. Authorization boundary

- The frontend is not an authorization boundary. Route guards (`ProtectedRoute` with `conversations.use`) only shape the UI; every call is authorized by the backend.
- Backend, verified in code: all 11 routes depend on `require_permission(conversations.use)`, and visibility is filtered by owner and non-expired. There is no admin bypass (super_admin gets 404 for another user's data).
- Since `d4ac0f4`, a disabled retry is ownership-checked before it is refused with 409.

### B7. Security and privacy

| Check | Result |
| --- | --- |
| Secrets | `.env.local` is git-ignored. Only `.env.example` is tracked, and it holds the API base URL only. |
| Token storage | In memory; the refresh cookie is HttpOnly. |
| Logging | No `console.*` calls in non-test source; no conversation content is logged. |
| XSS | No `dangerouslySetInnerHTML`. Untrusted text is rendered with `SafeMarkdown` or as plain text. |
| Dependencies | `npm audit --omit=dev`: 0 vulnerabilities. |
| Error text | Frontend-written only. A test uses a backend message containing "BACKEND SECRET TEXT" to check that it never appears. |

## 4. Verification run in this audit

| Check | Result |
| --- | --- |
| Frontend `vitest run` | 24 files, 348 tests passed |
| Frontend `tsc -b` | clean |
| Frontend `oxlint` | 0 warnings, 0 errors |
| Backend `ruff check .` | All checks passed |
| Backend `ruff format --check .` | 377 files already formatted |
| Backend full test suite | Not re-run here, to avoid writing to the test database during an audit. Its last run, at the same HEAD `d4ac0f4` (Step 5.6), gave 2642 passed and 3 skipped. |

The real-backend integration evidence is in the Step 5.5 report (75 API checks and 37 browser checks, assistant disabled), plus the Step 5.6 re-checks.

## 5. Findings

| # | Severity | Finding | Evidence | Recommendation |
| --- | --- | --- | --- | --- |
| F1 | **Medium** | A 5xx answer to a send is shown as **"Not sent"** (`failed`), with Edit offered, although the message may already be stored. With the assistant enabled, `accept_turn` commits the user message and turn before processing, so a later `500 turn_failed` (`TurnProcessingError`, "even the failure could not be recorded") means the message **was** stored. A gateway `502` or `504` in front of the API (for example on the Vercel deployment) is equally ambiguous. Edit then submits the text with a **new** client id. A second copy is refused while the stuck turn holds the conversation (409 `turn_in_progress`), but can be stored after recovery. | `useMessageSender.ts`: only `network` and `timeout` count as unknown. The `PendingMessage` doc lists "server error" as "did not store it". Backend: `turn_service.accept_turn` docstring and commit, `turns.py` `TurnProcessingError`. | Treat 5xx answers to a send (and a retry) as outcome **unknown**: "Not confirmed", Send again only, same id. At minimum `500 turn_failed`, `502` and `504`. Add tests. Frontend only. |
| F2 | **Medium** (readiness) | Backend `main` (`754eaef`, which carries the deployment support) lacks B1–B3, B5 and the 5.6 fix. Against `main`, this frontend: (a) gets 422 for `/conversations/capabilities` (parsed as a conversation id), so it permanently shows "We could not check whether assistant replies are available"; (b) gets 422 for `…/turns/latest`, so every conversation opens with a "status of the latest reply could not be loaded" alert; (c) cannot read `Retry-After` cross-origin; (d) gets the old 409-before-ownership answer on a disabled retry. Messaging itself still works. | `git show main:app/api/v1/endpoints/conversations.py` has no capabilities or latest routes; `main:app/main.py` exposes only the request-id header. | Merge `phase-1.2-conversation-intelligence` into backend `main`, or deploy the frontend only against the feature branch. **This is your decision**; nothing was merged. |
| F3 | **Medium** (verification gap) | The enabled-assistant flows have never run end to end against a real backend: completed reply, failed turn and Retry, processing turn with Cancel and "Check again", `turn_in_progress` from another tab, and duplicate-with-turn. Enabled mode needs **no LLM**: replies are deterministic (`replies.py`, `social.py`: fixed social replies and a "knowledge answers are not available yet" reply). | Step 5.5 report: retry and cancel of eligible turns "NOT TESTED". Mocked coverage in `ConversationTurns`, `ConversationRestore`, `ConversationChat`. | If wanted, run an isolated integration pass (a throwaway local database, a separate port) with `CONVERSATION_ASSISTANT_ENABLED=true` in **that process only**. This needs your explicit approval; it was not done here. |
| F4 | Low | Length is counted in UTF-16 code units (`string.length`), but the backend uses code points (`len()`). Characters outside the Basic Multilingual Plane, such as most emoji, count twice, so the frontend refuses some messages the backend accepts. The frontend is never more permissive. | `draft.ts` `checkDraft`; `service.check_message_length`. Checked: `"😀".length` is 2 in JS, `len("😀")` is 1 in Python. | Count with `[...text].length` in `checkDraft` and the counter. |
| F5 | Low (UX) | After a send, the sidebar keeps the conversation's old position and "last activity" until the list reloads. | `ConversationDetailPage` only calls `list.remove`; `useConversationList` has no update. | Optionally update or move the list item from the send result. |
| F6 | Low (UX, by design) | Leaving a conversation discards its draft and any unconfirmed (failed or unknown) messages. For an unknown outcome the message may be stored (it appears on return); if it was not, its text is lost silently. | Memory-only state, documented in Step 4 §"Nothing stored or logged locally". | Accept as designed, or warn before leaving while unconfirmed messages exist. No storage is needed. |
| F7 | Low | Only `getCapabilities` and `getLatestTurn` validate responses at runtime. List, get, send, get turn, retry and cancel trust the shape; a malformed body gives a `TypeError` and the generic text, and a turn's `conversation_id` is not checked against the request. | `api.ts` | Optional: reuse `isTurnWire` and `isMessageWire` for the turn-returning calls. |
| F8 | Low | Conversation pagination uses page numbers over a list ordered by activity. If activity changes between "Load more" requests, an item can be skipped (duplicates are merged, gaps are not). | `useConversationList.loadMore` | Acceptable at current page sizes. A cursor would need a backend change, so it is out of scope. |
| F9 | Low (docs) | `docs/FRONTEND_ARCHITECTURE.md` still says `api.ts` wraps "the nine" endpoints (now 11). Neither it nor the README says the frontend needs the backend feature branch. The Step 4 document's fixed 4,000 limit is historical; it has been dynamic since 5.4. | `FRONTEND_ARCHITECTURE.md` §"Conversations API" | Update in a docs change (not done: this audit does not edit existing documents). |
| F10 | Low (tests) | There is no committed end-to-end test for conversations. `e2e/` covers login, session and RBAC only. The Step 5.5 browser checks ran from a temporary script and cannot be repeated from the repository. | `e2e/`, `playwright.config.ts` | Optionally add a conversations Playwright spec that can run against a local backend. |
| F11 | Info | The 90 s send and retry timeout is fixed, while the backend's `CONVERSATION_TURN_TIMEOUT_SECONDS` can be set up to 3600 s. Above about 85 s, slow successes would show as "Not confirmed". That is safe, because a resend with the same id is answered `duplicate_message`. | `api.ts`; backend `config.py` | Keep the two in step if the backend setting changes. |
| F12 | Info | Several `role="alert"` regions can be present at once: failed or unknown pending messages, turn action errors, the restore failure and the capabilities failure. Each is a separate event, and 5.6 removed the one real duplicate. | `MessageStatus.tsx`, `CapabilitiesNotice.tsx` | None needed now. |
| F13 | Info | `services/stream-client.ts` is unused by conversations and kept for a later streaming phase, as documented. | `FRONTEND_ARCHITECTURE.md` | None. |

No finding weakens authorization or exposes data. F1 is the only correctness issue; it affects what the user is told after a server error, and can lead to a duplicate message.

## 6. Recommended order before the next phase

1. **F1:** a small frontend fix with tests, in its own step.
2. **F2:** your decision on merging the backend feature branch into `main`, or on the deployment target.
3. **F3:** if wanted, an isolated enabled-mode integration run (needs your approval to enable the assistant in a throwaway local process).
4. F4, F5, F9 and F10 together as a low-priority polish step. F6, F7 and F8 only if wanted.

## 7. Safety

No code, test or existing document was changed. No migrations were created or applied. No database was created, dropped or written to. Neon and production were not accessed. No server was started or stopped. No environment variable was changed. The assistant was not enabled. Nothing was committed or pushed.
