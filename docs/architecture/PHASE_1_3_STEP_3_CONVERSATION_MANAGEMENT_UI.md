# Phase 1.3 – Step 3: Conversation Management UI

**Status:** implemented on `main`, not yet committed at the time of writing. Verified with mocked API tests and a visual check (see Verification). **Not verified against a real conversation backend.**
**Builds on:** Step 1 audit (`PHASE_1_3_STEP_1_FRONTEND_ARCHITECTURE_AUDIT.md`) and Step 2 API layer (`src/features/conversations/api.ts`, `errors.ts`, `types.ts`).

## What was built

| Area | Behaviour |
|---|---|
| **Routes** | `/conversations` and `/conversations/:conversationId`, inside the existing `ProtectedRoute` plus `ProtectedRoute permissions={['conversations.use']}`. The route `handle: { fullBleed: true }` makes `AppLayout` fill the height under the header with no page padding. The detail screen is lazy-loaded, because it brings the Markdown renderer. |
| **Navigation** | A "Conversations" link in the header, shown only with `conversations.use`. Coaches do not see it, and opening the address shows "Access denied". The backend enforces this anyway (403). |
| **Layout** | `SidebarLayout`: the list beside the content from 1024 px, a drawer below that. The drawer now closes whenever the path changes (new `closeKey` prop), so picking a conversation on a phone shows it. |
| **List** | First page (20) on mount, then "Load more" until `items.length === total`. Each row shows the title (or *Untitled conversation*), last activity (relative, with the full date as a tooltip, or "Created …" when there are no messages) and the message count. The selected row is marked with `aria-current="page"`. Row heights are fixed and loading uses matching skeleton rows, so nothing shifts. |
| **Create** | "New conversation" in the sidebar, and "Start a conversation" in the empty state. One request at a time: a ref guard plus disabled buttons, which share one state. On success the conversation is added to the top of the list and opened. On failure a dismissible inline alert appears with frontend-written text. No title is sent (Step 1 audit, Q4). |
| **Open** | The id is validated as a UUID **before** any request. An invalid id shows "Conversation not found" without contacting the server. Loads `GET /conversations/{id}`, then the newest history page, `lastMessagePage(messageCount)`, with "Load earlier messages" for earlier pages. History is read-only: user text is plain text, assistant text goes through `SafeMarkdown`. The footer says "Sending messages is not available yet." |
| **Delete** | The trash button in the header opens `ConfirmDialog` (`role="alertdialog"`, focus starts on Cancel, Tab is trapped, Escape cancels, the page behind is inert, focus returns afterwards). One request at a time. On success, or on a 404 (already gone), the conversation is removed from the list and the app returns to `/conversations` with a notice. Other failures keep the dialog open with a frontend message. |
| **Not found** | A 404 or invalid id on open shows "Conversation not found" with a link back, and drops that id from the list. Deleted, expired, unknown and another user's conversations look identical. |
| **Errors** | `ConversationErrorState` chooses the title and action from `classifyError`: not found (link back), session ended (sign-in link), no access (no action), cannot connect or other (Try again). Text comes from `describeConversationError`; backend text is never shown. The request id is shown as a reference for unexpected errors. A 404 on the **list** means the server has no conversation endpoints, and says so. |

## Files

New, under `src/features/conversations/`:

- `hooks/useConversationList.ts`, `hooks/useConversation.ts`
- `components/ConversationSidebar.tsx`, `ConversationStates.tsx`, `DeleteConversationDialog.tsx`, `MessageHistory.tsx`, `icons.tsx`
- `pages/ConversationsPage.tsx`, `ConversationIndexPage.tsx`, `ConversationDetailPage.tsx`
- `context.ts` (outlet context), `display.ts` (title fallback)
- `errors.ts` gains `classifyError`

Shared:

- `components/ui/ConfirmDialog.tsx` (new)
- `components/ui/Button.tsx` (`danger` variant, `ref`)
- `components/layout/SidebarLayout.tsx` (`closeKey`)
- `components/layout/AppLayout.tsx` (nav link, `RouteHandle.fullBleed`)
- `app/router.tsx`
- `utils/format-time.ts` (new)

No new dependencies. State is kept in hooks plus an outlet context.

## Security notes

- No user id is sent or trusted. Ownership comes from the access token on the backend.
- Ids from the address bar are checked as UUIDs before a path is built (Step 2), and the UI treats an invalid id exactly like a 404.
- Nothing is logged and nothing is stored in web storage. The list and history live in memory and unmount on sign-out.
- No turn ids, attempt data or error codes are displayed.

## Limitations (not invented around)

- **No turn state on open.** The API has no way to list a conversation's turns or its latest turn, so a failed or in-progress reply from before the screen opened cannot be shown. This is Step 1 audit Q2, still open for the backend.
- **No titles.** The backend generates none and has no rename endpoint, so most conversations show *Untitled conversation*. This is Q4.
- **Offset pagination.** After creating or deleting while more pages exist, "Load more" may skip or repeat a row; duplicates are filtered by id. A reload shows the exact list.
- **Sending** is Step 4.

## Verification

- `vitest`: **205 tests pass** (31 new). The new tests cover the list, loading, empty, error, pagination, selection, create (single request, failure), open (newest page, earlier pages, invalid id, 404, 403, 401, network retry), delete (cancel, single request, 404 as already deleted, failure), access (nav link, coach blocked), `ConfirmDialog`, the `closeKey` drawer, and time formatting.
- `tsc -b`, `oxlint` and `vite build` are clean. The detail screen is a separate 127 kB chunk.
- **Visual check:** Chrome against the running frontend, with sign-in through the local backend (`main`). The conversation responses **and** the `conversations.use` permission were supplied by the test script inside the browser, because the backend on `main` has neither. This checks layout only, not integration.
- **Not verified:** a real conversation backend (`phase-1.2-conversation-intelligence` with migrations 0010–0012). That requires approval to run it locally.
