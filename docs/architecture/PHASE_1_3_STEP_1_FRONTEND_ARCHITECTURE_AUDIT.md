# Phase 1.3 – Step 1: Frontend Architecture and Backend Integration Audit

**Status:** audit only, for review. No frontend or backend code was changed.
**Date:** 2026-12-28
**Frontend:** `DSH-AI-BRAIN-FRONTEND`, branch `main`, HEAD `3e2b80b`, working tree clean.
**Backend:** `DSH-AI-BRAIN-BACKEND`, branch `phase-1.2-conversation-intelligence`, HEAD `5588cf0`. The brief named `645e413`; see §5.1.

Every finding is labelled:

- **[Verified]**: read in the code at the commits above, or confirmed by running the frontend's own checks.
- **[Recommendation]**: a proposal for later steps. Nothing has been built.

---

## 1. Executive summary

The frontend is a small, well-structured React 19 + TypeScript + Vite app. It has authentication, a profile page, route guards, error screens, and a set of UI primitives built for chat. It has **no conversation feature yet**. The architecture suits the backend's conversation API, and **no rewrite is needed**. Conversation work adds one feature folder, `src/features/conversations/`, and makes three small changes to shared services.

The backend's conversation API is implemented and consistent. It has nine endpoints under `/api/v1/conversations`. Access is limited to the conversation's owner and requires the `conversations.use` permission. Sending a message is idempotent through `client_message_id`. Turns are **synchronous**: the reply, or its failure, comes back in the response to `POST …/messages`. There is no streaming. With the assistant disabled, which is the current setting, a message is stored with **`turn: null` and no reply**.

Seven things need a decision or a small fix before or during integration. Details are in §5 and §10.

1. **`Retry-After` is not readable by the browser.** The backend's CORS settings do not expose this header, so the frontend cannot show how long to wait after a 429. This needs a one-line backend change, or the frontend falls back to a generic message.
2. **A failed or stuck turn cannot be found after a page reload.** Messages carry no turn data, and there is no endpoint that lists turns. Retry is only possible while the client still has the turn from the send response.
3. **Cancel cannot target the turn currently being processed.** In synchronous mode, the turn id arrives only when the request finishes. Cancel works for turns the client already knows about, including the one named in a `409 turn_in_progress`.
4. **The frontend's 15-second request timeout is shorter than the backend's 60-second turn deadline** (assistant enabled). Send and retry need a longer timeout, and a timeout must be treated as "unknown", not "failed".
5. **`ApiError.details` is typed too narrowly** for the backend's 409 details, which carry `turn_id`, `status` and `attempt_count`.
6. **Deployment risk:** the refresh cookie is `SameSite=strict`. A frontend and backend on two different `*.vercel.app` hosts count as different sites, and users would be signed out on every reload.
7. **The E2E test harness is not on the conversation branch.** `scripts/e2e_server.py` exists only on `test/auth-frontend-integration`, and Playwright defaults to the backend folder that is checked out on another branch.

**Recommended next step:** Phase 1.3 Step 2, conversation API integration. That means typed API functions and the three shared-service fixes, with unit tests and no UI. Before it starts, the backend team should be asked about items 1 and 2.

---

## 2. Current frontend architecture

### 2.1 Repository and toolchain [Verified]

| Item | Value |
|---|---|
| Branch / HEAD | `main` / `3e2b80b` "Add chat foundations…", in sync with `origin/main` |
| Working tree | clean (no unexpected changes) |
| Package manager | npm (`package-lock.json`) |
| Framework | React 19.3, React Router 7.18 (`createBrowserRouter`), **no Next.js** (client-side SPA, no server rendering) |
| Language | TypeScript 7.0, strict, `noUncheckedIndexedAccess`; project references: `tsconfig.app.json`, `tsconfig.node.json`, `tsconfig.node-tests.json`, `tsconfig.e2e.json` |
| Build | Vite 8 (`tsc -b && vite build`), `@vitejs/plugin-react`, Tailwind 4 via `@tailwindcss/vite`, alias `@` → `src` |
| HTTP | Axios 1.22 (`src/services/api-client.ts`), plus a fetch-based SSE client (`stream-client.ts`) |
| Rendering untrusted text | `react-markdown` 10.1 inside `SafeMarkdown` |
| Lint | oxlint, with `react/no-danger: error` |
| Tests | Vitest 5 + jsdom + Testing Library; Playwright (Chrome) for E2E |
| Environment | one variable, `VITE_API_BASE_URL`, validated at startup in `src/config/env.ts`. `.env.example` is committed; `.env.local` exists and was **not read**. |
| Dev server | port 5173, `strictPort` |

Checks run during this audit: `vitest run` gave **15 files, 130 tests passed**. `tsc -b` and `oxlint` were both clean. E2E was not run, because it needs the backend harness (§9.3).

### 2.2 Structure [Verified]

```
src/
  app/            App.tsx, providers.tsx, router.tsx
  config/         env.ts (only reader of import.meta.env)
  services/       api-client, api-error, api-paths, auth-session, auth-token, stream-client
  components/
    common/       NotFoundPage, RouteErrorPage, SafeMarkdown
    layout/       AppLayout (header + centred content), SidebarLayout (two-pane / drawer)
    ui/           Button, IconButton, Input, Textarea, Spinner
  features/
    authentication/  AuthProvider, auth-context, api, types, ProtectedRoute, LoginPage, ProfilePage, UserProfile
    dashboard/       DashboardPage
    system/          BackendStatus, useBackendHealth, api, types
  utils/          safe-url
  test/           setup.ts, auth-fixtures.ts
e2e/              login, session, rbac-security (+ fixtures)
docs/             FRONTEND_ARCHITECTURE.md, DEVELOPMENT_GUIDELINES.md, integration/
```

### 2.3 How it works [Verified]

- **Entry and routing:**
  - `main.tsx` → `App` → `AppProviders` (AuthProvider) → `RouterProvider`.
  - One layout route (`AppLayout`) with two error boundaries: the outer one full-page, the inner one keeping the header.
  - Public route `/login`. Protected routes `/` and `/profile` sit behind `ProtectedRoute`, which accepts an optional `permissions` list. 404 is handled.
- **Authentication:**
  - The access token is held in memory only (`auth-token.ts`). The refresh token is in an HttpOnly cookie, `dsh_refresh`, with path `/api/v1/auth`.
  - `authClient` sends the cookie and the `X-CSRF-Protection: 1` header to auth endpoints only.
  - Refresh is single-flight within a tab and serialised across tabs with Web Locks.
  - A reload restores the session by calling refresh.
  - A definite 401 on refresh emits `expired`, and AuthProvider redirects to login with a reason.
- **Authorization in the UI:** `useAuth().hasPermission()` and `ProtectedRoute permissions` hide screens. Both are documented as UX only. Roles and permissions come from the backend.
- **API layer:**
  - One Axios instance with base `VITE_API_BASE_URL + /api/v1` and a 15-second timeout.
  - A request interceptor adds `Authorization: Bearer`.
  - A response interceptor turns every failure into `ApiError` (`kind`, `status`, `code`, `requestId`, `details`). On a 401 it refreshes once and retries once.
  - Feature `api.ts` files are the only callers. Components never import Axios.
- **State:** React state and context only. AuthProvider holds the auth state, and feature hooks (`useBackendHealth`) hold their own request state. There is **no global store or data-fetching library**.
- **Forms:** plain controlled inputs with frontend-written validation messages (`LoginPage`). No form library.
- **Errors:**
  - Backend error text is never shown. The frontend maps `ApiError` to its own wording (guideline 8: `describeError` in LoginPage, `describeHealthError` in BackendStatus).
  - Request ids are shown as a reference.
  - Route errors render `RouteErrorPage`.
- **Loading:** `role="status"` text and the `Spinner` primitive.
- **Chat groundwork (Phase 2, unused so far):**
  - `SidebarLayout`: sidebar on large screens and a drawer below 1024 px, with `inert` content, Escape and focus return.
  - `Textarea`: grows with its content.
  - `IconButton`: requires a label.
  - `SafeMarkdown`: no raw HTML, a whitelist of elements, only `http`/`https` links, images shown as their alt text.
  - `stream-client.ts`: SSE.
- **Responsive and accessibility:** Tailwind breakpoints, a skip link, labelled inputs, `aria-invalid` and `aria-describedby`, `role="alert"` and `role="status"`, focus-visible outlines, and the drawer's focus management.
- **Logging:** no `console.*`, `localStorage` or `sessionStorage` in application code.

---

## 3. Existing reusable components

| Existing piece | Reuse for conversations | Change needed |
|---|---|---|
| `SidebarLayout` | ConversationLayout shell (list on the left, chat on the right, drawer on phones) | None. It needs a parent with a definite height (the chat route must be full-height under the header). |
| `Button`, `IconButton`, `Input`, `Textarea`, `Spinner` | New conversation, send, retry, cancel, delete, composer, request-in-flight state | None |
| `SafeMarkdown` | Rendering assistant message content | None. User messages render as plain text. |
| `ProtectedRoute permissions` | Guard `/conversations` with `['conversations.use']` | None |
| `RouteErrorPage`, `NotFoundPage` | Unexpected failures and unknown routes | None |
| `describe*Error` pattern | `describeConversationError` (frontend-written text per code) | New function, same pattern |
| `apiClient`, `ApiError`, `toApiError` | All conversation calls | Small changes, §4.3 |
| `useBackendHealth` pattern | Hook shape for conversation hooks | None |
| `AppLayout` | Header and sign-out | Add a "Conversations" link, shown only with `conversations.use` |
| `stream-client.ts` | **Not used** by the implemented API (synchronous JSON) | Keep for a later asynchronous or streaming phase. Do not delete. |

**Should not be changed:** the token storage model, the refresh single-flight and Web Locks logic, the CSRF header on auth calls, `SafeMarkdown`'s whitelist and URL rules, the `no-danger` lint rule, the "frontend-written error text only" rule, and `env.ts` as the only environment reader.

---

## 4. Existing API architecture

### 4.1 What fits as is [Verified]

- **Path style:** the base URL plus `/api/v1` plus resource paths matches the backend prefix. Conversation calls are `apiClient.get('/conversations')` and so on.
- **Authentication:** conversation endpoints need only the bearer token. No cookie and no CSRF header are needed, and the existing interceptor already does this.
- **401 handling:** a 401 means the request was rejected before it ran, so refresh-then-retry is safe even for `POST …/messages`. Idempotency through `client_message_id` adds a second safety net.
- **Error envelope:** `{error:{code,message,request_id,details}}` matches what `httpErrorFromBody` parses.
- **Pagination envelope:** `{items,total,page,page_size}` matches existing backend conventions.

### 4.2 Mismatches [Verified]

| # | Mismatch | Effect |
|---|---|---|
| M1 | `ApiError.details` is typed `{field,message}[]`. Conversation 409s carry `{turn_id,status,attempt_count}` or, for duplicates, `{field,message,message_id,assistant_message_id,turn_id,turn_status}`. | The data is kept at runtime (the array is passed through) but has the wrong type, so callers cannot read `turn_id` safely. |
| M2 | `ApiError` does not keep response headers. The backend also does not list `Retry-After` in CORS `expose_headers` (only the request-id header). | The UI cannot show how long to wait after a 429 when the frontend and API are on different origins. |
| M3 | Axios timeout is 15 s. With the assistant enabled, `POST …/messages` and `…/retry` can take up to `CONVERSATION_TURN_TIMEOUT_SECONDS` (60 s) plus context and storage time. | A slow but successful turn would show as a timeout. |
| M4 | The Phase 2 SSE client and the draft contract's streaming section do not match the implementation, which has no streaming. | No code change. Documentation only (§13). |

### 4.3 Recommended changes [Recommendation]

1. **Widen `ApiError.details`** to `ReadonlyArray<Record<string, unknown>>`. Add small typed readers in the conversation feature, such as `readTurnRef(error)` → `{turnId,status,attemptCount} | null` and `readDuplicate(error)`. These validate fields before use, because a 409 `turn_in_progress` raised from the database's unique-index path carries no details.
2. **Add `retryAfterSeconds?: number`** to `ApiError`, read from the `Retry-After` header when the browser can see it. Ask the backend to add `Retry-After` to `expose_headers` (one line in `app/main.py`). Until then, the UI says "Please wait a minute and try again", since the limit window is 60 s.
3. **Per-request timeout** for send and retry, about 90 s (deadline plus margin), passed as an Axios option in the conversation `api.ts`. The global 15 s stays.
4. **A timeout or network error on send means "unknown", not "failed".** Keep the pending message with its `client_message_id` and offer "Try again", which resends the **same** id. The backend then either stores it or answers `409 duplicate_message` with the stored ids (§8.4).

### 4.4 State and caching [Recommendation]

- No new state library: no React Query, Redux or Zustand. The app already uses context plus feature hooks, and conversation state is local to one screen.
- `useConversationList()`: the list page, refresh, create and delete. Data stays in memory and is refetched after a mutation and when the screen mounts.
- `useConversation(id)`: the conversation, its messages and pending sends, managed with `useReducer`.
  - Messages are keyed by `id` and ordered by `sequence_number`.
  - Pending sends are keyed by `client_message_id` until confirmed.
  - The last known turn is kept per user message.
- On sign-out or `expired`, conversation state unmounts with the protected routes. Nothing is persisted to storage.
- The list is ordered by the server (`updated_at` descending). After a send, move that conversation to the top locally and refetch quietly.

---

## 5. Backend API contract findings

### 5.1 Branch state [Verified]

- `phase-1.2-conversation-intelligence` is checked out in a separate worktree, `DSH-AI-BRAIN-BACKEND-phase0`.
- HEAD is `5588cf0`. That is two commits after the reported `645e413`: `588af2f` "Vercel deployment support" and `5588cf0` "QDRANT_ENABLED switch". The local branch matches `origin`.
- The worktree has **uncommitted changes that are not part of this audit**: `app/main.py`, which adds a `GET /` root endpoint, and an untracked `tests/unit/test_root_endpoint.py`. They were left untouched. They do not affect conversation routes.
- Between the auth code the frontend was tested against (`2b294ed`) and HEAD, one auth change was found. `REFRESH_REUSE_GRACE_SECONDS` (default 0) adds a grace window for concurrent refreshes. It is compatible with the frontend, and the frontend's single-flight refresh is still needed.
- This audit read the code. The backend was **not run** on this branch, because that would require applying migrations 0010–0012 to a database, which the brief forbids. The backend's reported result of 2583 passed was not re-run here.

### 5.2 Endpoints [Verified]: `app/api/v1/endpoints/conversations.py`

Every route requires a valid bearer token **and** `conversations.use`.

| Method and path | Body | Success | Notes |
|---|---|---|---|
| `POST /conversations` | optional `{title?: string}` (1–200 characters after trimming, no control characters) | `201` Conversation + `Location` header | No title is generated. `title` is `null` unless sent. |
| `GET /conversations?page=1&page_size=20` | none | `200` `{items: Conversation[], total, page, page_size}` | `page` 1–10000, `page_size` 1–100, default 20. Ordered by `updated_at` descending, then `id`. |
| `GET /conversations/{id}` | none | `200` Conversation | |
| `DELETE /conversations/{id}` | none | `204` | Hard delete, including all messages. |
| `GET /conversations/{id}/messages?page=1&page_size=50` | none | `200` `{items: Message[], total, page, page_size}` | **Oldest first** (`sequence_number`). Default 50, maximum 100. |
| `POST /conversations/{id}/messages` | `{content: string, client_message_id: uuid}` | `201` `{user_message, assistant_message \| null, turn \| null}` | Content is trimmed, 1–4000 characters (setting `CONVERSATION_MESSAGE_MAX_CHARS`; tab, LF and CR allowed). |
| `GET /conversations/{id}/turns/{turn_id}` | none | `200` `{turn, assistant_message \| null}` | |
| `POST /conversations/{id}/turns/{turn_id}/retry` | `{attempt_count: int}` (the count the client last saw) | `200` `{turn, assistant_message \| null}` | Refused while the assistant is disabled. |
| `POST /conversations/{id}/turns/{turn_id}/cancel` | none | `200` `{turn, assistant_message: null}` | Works with the assistant enabled or disabled. Cancelling an already-cancelled turn returns it unchanged. |

**Not implemented:** renaming a conversation (no PATCH), search, a list-turns endpoint, streaming, citations or sources, choosing an agent, and an endpoint that reports whether the assistant is enabled.

Request bodies forbid unknown fields (`extra="forbid"`), so the client can never send `user_id` or a role.

### 5.3 Shapes [Verified]: `app/modules/conversation/schemas.py`

```ts
Conversation { id: uuid; title: string|null; status: 'active'|'archived'; message_count: number;
               created_at: iso; updated_at: iso; last_message_at: iso|null; expires_at: iso }
Message      { id: uuid; conversation_id: uuid; sequence_number: number; role: 'user'|'assistant';
               content: string; client_message_id: uuid|null; created_at: iso }
TurnSummary  { id: uuid; conversation_id: uuid; user_message_id: uuid; assistant_message_id: uuid|null;
               status: 'pending'|'processing'|'completed'|'failed'|'cancelled';
               attempt_count: number; max_attempts: number; error_code: string|null;
               retryable: boolean; created_at: iso; finished_at: iso|null }
```

- Responses never include the owner id, an attempt token, a worker id or lease data.
- `archived` is reserved; nothing sets it yet.
- Turn `error_code` values: `provider_timeout`, `provider_unavailable`, `provider_rejected`, `invalid_reply`, `processing_error`, `worker_lost`, `conversation_expired`, `conversation_advanced`, `owner_unauthorized`. Which of these can be retried is listed in §8.3.
- `retryable` is computed by the server: the turn failed, the code is retryable, and attempts remain.

### 5.4 Status codes and error codes [Verified]

| Status | `error.code` | When | `details` |
|---|---|---|---|
| 401 | `not_authenticated` | Missing, invalid or expired token (`WWW-Authenticate: Bearer`) | none |
| 403 | `permission_denied` | User lacks `conversations.use`. Today that is **coach**; member, owner, admin and super_admin have it. | none |
| 404 | `not_found` | Unknown id, **another user's** conversation or turn, or an **expired** conversation. All look the same. | none |
| 409 | `duplicate_message` | `client_message_id` already stored in this conversation | `[{field, message, message_id, assistant_message_id, turn_id, turn_status}]` |
| 409 | `turn_in_progress` | A turn is pending or processing in this conversation (send or retry) | `[{turn_id, status, attempt_count}]`, or **none** on the unique-index path |
| 409 | `turn_state_changed` | Retry with a stale `attempt_count` or on a non-failed turn; cancel on a completed or failed turn | `[{turn_id, status, attempt_count}]` |
| 409 | `turn_not_retryable` | The failure code is not retryable | as above |
| 409 | `turn_attempts_exhausted` | `attempt_count >= max_attempts` (default 3) | as above |
| 409 | `turn_not_latest` | A later message exists | as above |
| 409 | `assistant_disabled` | Retry while `CONVERSATION_ASSISTANT_ENABLED=false` | none |
| 409 | `conflict` | Storage collision ("could not be stored, try again") | none |
| 422 | `validation_error` | Schema errors (`field` like `body.content`, input never echoed) or content over the configured limit (`field: "content"`) | `[{field, message}]` |
| 429 | `rate_limited` | More than `CONVERSATION_USER_MESSAGES_PER_MINUTE` (default **20**) user messages in a sliding 60 s, across all of the user's conversations. Refused messages are not stored. | `Retry-After` header (not readable cross-origin, §4.2 M2) |
| 500 | `internal_error`, `turn_failed` | Unexpected error, or a turn failure that could not even be recorded | none |
| 503 | `service_unavailable` | Database unavailable | none |

### 5.5 Ownership and retention [Verified]

- Every query filters on `user_id = caller` and `expires_at > now()`.
- A conversation expires `CONVERSATION_RETENTION_DAYS` (default 30) after its last message. Each message renews the date. After that it answers 404 and is purged.
- Pagination is by offset. To show the newest messages first, request the last page: `ceil(message_count / page_size)`. Earlier pages give "Load earlier messages".

---

## 6. Authentication and security findings

| Area | Finding | Label |
|---|---|---|
| Token storage | Access token in memory. Refresh token in an HttpOnly cookie scoped to `/api/v1/auth`. Nothing in web storage. | Verified, keep |
| CSRF | Cookie-based auth calls send `X-CSRF-Protection`. Conversation calls use bearer tokens only, so they are not exposed to CSRF. | Verified |
| Session expiry | The 401 → refresh → retry-once path works for conversation calls. A failed refresh redirects to login with `reason: 'expired'`. | Verified |
| Authorization boundary | The backend enforces `conversations.use` and ownership on every route, and again in the service layer. The frontend guard is UX only. | Verified |
| Cross-user access | Another user's ids return 404, identical to unknown ids. The UI must show "not found or no longer available" and never reveal that a conversation exists. | Verified / Recommendation |
| Coach role | Coaches lack `conversations.use`. Hide the nav link and guard the route, and still handle a 403. | Recommendation |
| XSS | `SafeMarkdown` (no raw HTML, safe URLs, `no-danger` lint) for assistant text. Render **user** text as plain text with `white-space: pre-wrap`. Titles are plain text. | Verified tools / Recommendation |
| Internal turn data | `TurnSummary` exposes no attempt token, worker id or lease. Do not log or render `turn_id` beyond what the UI needs, and never show raw `error_code` values. | Verified / Recommendation |
| Browser logs | No `console.*` in app code. Keep it that way for message content, titles and tokens. | Verified |
| Error text | Show frontend-written text per `error.code` (guideline 8), never `error.message` from the backend. Show `request_id` as a reference. | Recommendation |
| Cookie site policy | `COOKIE_SAMESITE` defaults to `strict`. The frontend and API must be **same-site**, for example `app.example.com` and `api.example.com`. Two `*.vercel.app` hosts are cross-site, because `vercel.app` is on the Public Suffix List. The refresh cookie would not be sent, and every reload would sign the user out. | Verified config / deployment risk |
| CORS | Allowed origins are explicit, with credentials and `Authorization`/CSRF headers allowed. Only the request-id header is exposed (M2). | Verified |

---

## 7. Conversation UI architecture proposal [Recommendation]

Route: `/conversations` and `/conversations/:conversationId`, inside `ProtectedRoute permissions={['conversations.use']}`, rendered full-height under the header.

| Component | Responsibility | Inputs (props) | Outputs (callbacks) | API | State | Reuses |
|---|---|---|---|---|---|---|
| **ConversationLayout** | Page shell: list beside the chat, drawer on phones | `sidebar`, `children` | none | none | none | `SidebarLayout` |
| **ConversationSidebar** | New-conversation button and the list, with loading and error states | `activeId` | `onCreate`, `onSelect` | via `useConversationList` | list hook | `Button` |
| **ConversationList** | Paged list ordered by the server; "Load more" | `items`, `activeId`, `hasMore` | `onSelect`, `onLoadMore`, `onDelete` | none (data from the hook) | none | none |
| **ConversationItem** | One row: title or "Untitled conversation", relative last-message time, delete action with confirmation | `conversation`, `active` | `onSelect`, `onDelete` | none | local confirmation | `IconButton` |
| **ConversationHeader** | Title, expiry notice (for example "Deleted after {date} without activity"), delete | `conversation` | `onDelete` | none | none | `IconButton` |
| **MessageList** | Ordered messages, "Load earlier", scroll to the newest on send, `aria-live="polite"` for new assistant messages | `messages`, `pendingSends`, `turnsByMessage`, `hasEarlier` | `onLoadEarlier`, `onRetry`, `onCancel`, `onResend` | none | scroll position | none |
| **MessageBubble** | One message. User: plain text. Assistant: `SafeMarkdown`. Shows the send state of the user's own message (sending, saved, not sent). | `message` or `pendingSend`, `turn?` | `onResend` | none | none | `SafeMarkdown` |
| **MessageInput** | Composer: Enter sends, Shift+Enter adds a new line, character count against 4000, disabled while a send is in flight, generates `client_message_id` | `disabled`, `maxLength` | `onSend(content, clientMessageId)` | none | draft text | `Textarea`, `IconButton` |
| **TurnStatus** | Shows a **real** turn state under the user message it answers: failed (with frontend text for `error_code`), cancelled, in progress (only when the server said so). Nothing when `turn` is null. | `turn` | none | none | none | none |
| **RetryButton** | Shown only when `turn.retryable` and the assistant is enabled; sends `attempt_count` | `turn`, `busy` | `onRetry(turn)` | `POST …/retry` (through the hook) | none | `Button` |
| **CancelButton** | Shown only for a known pending or processing turn (from a 409 `turn_in_progress` or `GET turn`) | `turn`, `busy` | `onCancel(turn)` | `POST …/cancel` (through the hook) | none | `Button` |
| **ConversationEmptyState** | No conversations yet, or none selected; a "Start a conversation" action. No invented suggested questions. | `onCreate` | `onCreate` | none | none | `Button` |
| **ConversationErrorState** | Load failures with frontend text by code (404 → "not found or no longer available", 403, network, 5xx) and Retry | `error`, `onRetry` | `onRetry` | none | none | `describeConversationError` |

Hooks own every API call. Components receive data and callbacks only, so they can be tested without network mocks.

---

## 8. Turn lifecycle integration strategy

### 8.1 What the backend does [Verified]

| Situation | `POST …/messages` result |
|---|---|
| **Assistant disabled** (now) | `201`, `assistant_message: null`, **`turn: null`**. Any number of messages may follow. |
| Assistant disabled, but a turn is left in flight from an enabled period | `409 turn_in_progress` with `turn_id` (unless its lease expired, in which case it is recovered and the message is stored) |
| Enabled, reply decided | `201`, `assistant_message` set, `turn.status: 'completed'` |
| Enabled, decision failed | `201`, `assistant_message: null`, `turn.status: 'failed'`, `error_code`, `retryable` |
| Enabled, turn cancelled while deciding | `201`, `assistant_message: null`, `turn.status: 'cancelled'` |
| Same `client_message_id` again | `409 duplicate_message` with the stored message, reply and turn ids |
| Another turn in flight | `409 turn_in_progress` |
| Over the rate limit | `429 rate_limited`, nothing stored |

Turns are **synchronous**. `POST` returns only after the turn ends, and does not return `pending` or `processing` in normal operation. `pending` exists for a future asynchronous mode. `processing` can be seen through `GET turn` or `409` details.

### 8.2 Frontend rules [Recommendation]

1. **Never assume a reply.** `turn === null` means "saved, no reply". The user message shows as saved, and nothing else appears. Wording such as "Message saved. Replies aren't available yet." is shown once per conversation, not on every message. No placeholder, typing indicator, fake processing or invented reply.
2. **The only "in progress" state shown is the real HTTP request.** While `POST` is in flight, the user's own message shows "Sending…". That is the honest state of the request, not a claim that the assistant is typing.
3. **Learn whether the assistant is enabled from responses.** There is no endpoint for it. Treat a `turn: null` response or a `409 assistant_disabled` as disabled and hide Retry. Ask the backend for a capability flag (§13 Q3).
4. **Completed:** add `assistant_message` after the user message, in `sequence_number` order.
5. **Failed:**
   - Show `TurnStatus` with frontend text for the code. Examples: "The reply took too long." for `provider_timeout`, "The reply couldn't be prepared." for the others, and "This conversation moved on." for `conversation_advanced`.
   - Show RetryButton only if `turn.retryable`.
6. **Cancelled:** show "Reply cancelled." and no Retry. The server does not allow retrying a cancelled turn.

### 8.3 Retry [Recommendation, rules Verified]

- Send `{attempt_count: turn.attempt_count}`. If the button is pressed twice, the server starts the attempt only once.
- On `200`, replace the turn and add the reply if there is one.
- On `409 turn_state_changed`, `GET` the turn and redraw.
- On `turn_not_retryable`, `turn_attempts_exhausted`, `turn_not_latest` or `assistant_disabled`, hide Retry and show the matching frontend text.
- Retryable codes: `provider_timeout`, `provider_unavailable`, `invalid_reply`, `processing_error`, `worker_lost`. The maximum is 3 attempts by default.
- **Limitation:** after a page reload, a failed turn cannot be found (messages have no turn data, and there is no list-turns endpoint), so Retry is available only within the session that received it (§13 Q2).

### 8.4 Duplicates and unknown outcomes [Recommendation]

- Generate `client_message_id` with `crypto.randomUUID()` **when the user presses Send**, and keep it for every resend of that text.
- After a timeout or network error, offer "Try again" with the **same** id.
- On `409 duplicate_message`, the message was stored:
  - If `details.turn_id` is present, `GET` the turn (it returns the reply if there is one).
  - Otherwise, refetch the last page of messages.
  - Then mark the pending message as saved. Never show this 409 to the user as an error.

### 8.5 Cancel [Recommendation, rules Verified]

- In synchronous mode, the client has no `turn_id` while its own request is in flight, so **cancel cannot target the current request's turn**. Aborting the HTTP request does **not** cancel the turn.
- CancelButton appears where a pending or processing turn is known: from `409 turn_in_progress` details, as a banner reading "A reply to an earlier message is still being prepared." with Refresh (`GET` turn) and Cancel.
- If those details are missing, show the banner with Refresh only, which refetches messages.
- On `409 turn_state_changed` from cancel, the turn finished first. `GET` it and redraw.

### 8.6 Polling [Recommendation]

None is needed in synchronous mode. `GET turn` is used only for recovery: after a duplicate, a state conflict, or the Refresh action in the in-progress banner. Polling with backoff belongs to the future asynchronous mode (backend decision O3).

---

## 9. Testing strategy

### 9.1 Tools [Verified]

- Vitest, jsdom and Testing Library for unit and component tests, with Axios mocked per test as in the existing `api.test.ts` files.
- Server tests (`*.server.test.ts`) with a real `node:http` server, for transport behaviour.
- Playwright against a real local backend, for E2E.
- No new tools are needed.

### 9.2 Tests to add [Recommendation]

| Area | Level | Cases |
|---|---|---|
| API client changes | unit | `details` with extra keys kept and typed readers; `retryAfterSeconds` parsed when present and absent; per-request timeout respected |
| `conversations/api.ts` | unit | Each of the 9 calls: path, method, body, parsing; `client_message_id` passed through; no `user_id` ever sent |
| Auth failures | unit / E2E | 401 → refresh → retry once; refresh 401 → redirect with "expired"; 403 for coach → access message |
| Conversation loading | component | List loading, empty, error and paged states; 404 for an unknown or other user's id → not-found state (same text for both) |
| Message submission | component | Disabled flow (`turn: null`) shows saved and no reply; enabled completed; enabled failed with retryable and non-retryable codes |
| Duplicate submission | unit / component | Timeout → resend with the same id → 409 duplicate → recovered without an error shown |
| Rate limiting | component | 429 with and without `Retry-After`; nothing appears as stored |
| Turn transitions | unit (reducer) | pending, processing, completed, failed, cancelled each drawn only from server data |
| Retry | component | Sends the seen `attempt_count`; each 409 code handled; double press sends once |
| Cancel | component | Banner from `turn_in_progress` details; cancel success; `turn_state_changed` → refetch |
| Network failures | unit / component | Network, timeout and 5xx text; state preserved for retry |
| Session expiry | E2E | Expired session mid-conversation → login → back to the conversation |
| Ownership | E2E | User B opens user A's conversation URL → not found; nothing leaks in the list |
| Responsive and accessibility | component / E2E | Drawer at phone width; keyboard-only send; `aria-live` announcement; focus after send |
| XSS | component | Script and `javascript:` links in assistant content are neutralised; user text is not parsed as Markdown |

### 9.3 E2E prerequisites [Verified gap]

- `scripts/e2e_server.py` exists only on backend branch `test/auth-frontend-integration` (`463b1e9`), not on `phase-1.2-conversation-intelligence`.
- `playwright.config.ts` defaults to `../DSH-AI-BRAIN-BACKEND`, which is checked out on `stage-3.8.2-retrieval-foundations` and has no conversation endpoints.
- Before conversation E2E: merge the harness into the conversation branch, then run with `E2E_BACKEND_DIR` pointing at that worktree.
- The harness seeds one account per role, including a coach for the 403 case, and must keep the assistant **disabled**. A separate, explicitly enabled run is needed to cover turn outcomes. The backend's deterministic processors make that possible without an LLM.

---

## 10. Technical risks

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| R1 | `Retry-After` hidden by CORS | Vague rate-limit message | Backend adds it to `expose_headers`; frontend fallback text |
| R2 | Turns cannot be found after reload | No Retry or Cancel after reload; a stuck turn is seen only through 409 | Backend adds turn data to messages or a latest-turn field (Q2); meanwhile handle the 409 banner |
| R3 | 15 s timeout vs. 60 s turn deadline | False "failed" for slow turns | Per-request timeout; timeout means "unknown" plus idempotent resend |
| R4 | Cross-site deployment with `SameSite=strict` | Sign-out on every reload | Same-site hosts (custom domain for both), or a backend decision on `lax` |
| R5 | E2E harness on another branch | No integration coverage | Merge the harness first (Step 9 dependency) |
| R6 | Offset pagination while new messages arrive | Duplicated or skipped rows between pages | Deduplicate by `id`, sort by `sequence_number`, base "Load earlier" on the lowest sequence held |
| R7 | No conversation titles | List of identical "Untitled" rows | Product decision (Q4): send a title at creation, or the backend adds generated titles or rename |
| R8 | Expectations from the screenshot design (agent tabs, retrieval view, suggestions) | Building features with no backend behind them | Out of scope until the backend provides agents, retrieval and citations; no hard-coded agents |
| R9 | Uncommitted changes in the backend worktree | Confusion over what is deployed | The owner commits or discards `app/main.py` and the root endpoint test |

---

## 11. Recommended frontend folder structure [Recommendation]

```
src/features/conversations/
  api.ts                    # the 9 calls, typed; send/retry with a long timeout
  types.ts                  # Conversation, Message, TurnSummary, page types (from §5.3)
  errors.ts                 # describeConversationError, readTurnRef, readDuplicate
  turn-state.ts             # pure reducer: messages, pending sends, turns
  hooks/
    useConversationList.ts
    useConversation.ts
  components/
    ConversationLayout.tsx  ConversationSidebar.tsx  ConversationList.tsx  ConversationItem.tsx
    ConversationHeader.tsx  MessageList.tsx  MessageBubble.tsx  MessageInput.tsx
    TurnStatus.tsx  RetryButton.tsx  CancelButton.tsx
    ConversationEmptyState.tsx  ConversationErrorState.tsx
  pages/
    ConversationsPage.tsx   # /conversations and /conversations/:conversationId
  *.test.ts(x)              # next to each file, as elsewhere
e2e/conversations.e2e.ts
```

Shared changes, all small: `services/api-error.ts` (details type, `retryAfterSeconds`), `app/router.tsx` (routes), `components/layout/AppLayout.tsx` (nav link and a full-height variant), and docs.

---

## 12. Phase 1.3 implementation roadmap [Recommendation]

| Step | Scope | Depends on | Done when |
|---|---|---|---|
| **2. Conversation API integration** | `types.ts`, `api.ts`, `errors.ts`; `ApiError` details and `retryAfterSeconds`; per-request timeout | Audit approval; answers to Q1 and Q2 preferred | Unit tests for all 9 calls and error readers pass; no UI |
| **3. Conversation management UI** | Routes and guard, nav link, layout, sidebar, list, item, header, empty and error states, create and delete | Step 2 | List, create, open, delete and not-found work against a local backend |
| **4. Chat interface and message handling** | MessageList, MessageBubble, MessageInput, history paging, pending sends, idempotent resend, the disabled-assistant path | Step 3 | Messages send and reload correctly with the assistant disabled; duplicate recovery tested |
| **5. Turn lifecycle integration** | Reducer for turn outcomes, TurnStatus, completed and failed rendering, in-progress banner from 409 | Step 4; an enabled local backend for manual checks | Every state in §8.1 drawn from server data only |
| **6. Retry, cancellation and error handling** | RetryButton, CancelButton, every 409 code, 422, 429, 5xx text | Step 5 | Component tests for every code in §5.4 |
| **7. Authentication and security integration** | 401 and refresh during a conversation, 403 coach, 404 ownership, XSS checks, no logging, sign-out clears state | Steps 3–6 | Security test list in §9.2 passes |
| **8. Responsive UI and accessibility** | Drawer behaviour, keyboard flow, focus after send, `aria-live`, contrast, 44 px targets | Steps 3–6 | Manual checks plus component tests at phone and desktop widths |
| **9. Frontend testing** | Conversation E2E (disabled run, plus an enabled run with deterministic processors) | E2E harness merged into the conversation branch (R5) | E2E green against a local throwaway database |
| **10. Final readiness audit** | Re-check §5 against the backend HEAD, security review, docs | Steps 2–9 | Report and sign-off |

Steps 5 and 6 can run alongside step 4 once the reducer exists. Step 7's checks are written during steps 3–6 and collected in step 7.

---

## 13. Open questions and architectural decisions

| # | Question | Owner | Why it matters |
|---|---|---|---|
| Q1 | Add `Retry-After` to CORS `expose_headers`? | Backend | Accurate 429 messages (R1) |
| Q2 | Expose the latest turn per conversation, or turn data per user message (for example `turn: TurnSummary \| null` on `MessageResponse`, or `GET …/turns?latest=true`)? | Backend | Retry and Cancel after reload; stuck-turn visibility (R2) |
| Q3 | Expose whether the assistant is enabled (for example in `/health` or a `/conversations/capabilities` endpoint)? | Backend | Show "replies not available" before the first send, instead of inferring it |
| Q4 | Titles: should the frontend send one at creation (for example the first 60 characters of the first message), or will the backend generate titles or add rename? | Product / backend | List usability (R7). Sending one means creating the conversation on first send. |
| Q5 | Production hosts: same-site domains for the frontend and API? | DevOps | Required by `SameSite=strict` (R4) |
| Q6 | Merge `scripts/e2e_server.py` into the conversation branch? | Backend | E2E coverage (R5) |
| Q7 | Asynchronous turns (O3): when? They would make `pending` real, enable Cancel for the current turn, and may bring back streaming (`stream-client.ts`). | Backend / product | Changes Steps 5–6 |
| Q8 | Should coaches get `conversations.use`? | Product | Today they get 403 |
| Q9 | `docs/CONVERSATION_API_CONTRACT.md` still describes SSE streaming and citations as the plan. Mark those sections as future work, pointing at the Phase 1.2 docs as the source of truth? | Backend docs | Avoid building against the draft |

**Decisions proposed for approval:**

- **D1.** Keep the existing architecture: feature folder, Axios client, context plus hooks. No new dependencies.
- **D2.** Synchronous JSON integration. The SSE client stays unused until the backend streams.
- **D3.** The UI shows only server-reported turn states plus the real request-in-flight state. No simulated responses.
- **D4.** Idempotent sends: one `client_message_id` per user action, reused on resend.
- **D5.** Frontend-written error text for every conversation error code; the backend's `message` is never shown.
- **D6.** Route guarded by `conversations.use` for UX; the backend stays the only authorization boundary.
