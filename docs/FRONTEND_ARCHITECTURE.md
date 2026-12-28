# Frontend Architecture

React 19 + TypeScript (strict) + Vite, styled with Tailwind CSS 4, routed with React Router 7,
HTTP via Axios (JSON) and `fetch` (streams), untrusted markdown via react-markdown. Zustand is **not** installed: add it only when state must be shared across
features and React context/local state is no longer enough.

The frontend talks **only** to the DSH AI Brain backend API. It never connects to PostgreSQL,
Qdrant or LLM providers and holds no secrets.

## Directory layout

```
src/
  main.tsx                Entry: mounts <App/>, loads global CSS
  app/                    Application shell (composition only, no business logic)
    App.tsx               Providers + RouterProvider
    router.tsx            Route table; protected routes are wrapped in <ProtectedRoute/>
    providers.tsx         All app-wide context providers in one place
  config/
    env.ts                The ONLY reader of import.meta.env; validates values at startup
  services/               Cross-feature infrastructure
    api-client.ts         Single Axios instance: base URL + /api/v1, auth header, error normalisation,
                          one refresh + one retry on 401
    api-error.ts          ApiError type + toApiError(): every failure becomes one shape
    api-paths.ts          API base URL constants
    auth-token.ts         In-memory access token holder
    auth-session.ts       Cookie endpoints (login/refresh/logout), single-flight + cross-tab refresh, session events
    stream-client.ts      fetch-based Server-Sent Events client: same token, refresh and ApiError as api-client
  components/             Reusable, feature-agnostic UI
    ui/                   Primitives: Button, Input, Textarea (auto-grow), IconButton, Spinner;
                          styling + accessibility, no data fetching
    layout/               Page chrome (AppLayout: header, skip link, <main>);
                          SidebarLayout: sidebar column on large screens, drawer on small ones
    common/               Shared screens (NotFoundPage, RouteErrorPage) and SafeMarkdown
  features/               One folder per product area; owns its UI, hooks, API calls and types
    system/               Backend connectivity: api.ts, types.ts, hooks/useBackendHealth, components/BackendStatus
    authentication/       AuthProvider/useAuth, ProtectedRoute, LoginPage, ProfilePage, UserProfile, api.ts, types
    dashboard/            Landing page
    chat/ knowledge/ agents/ settings/   Reserved for upcoming stages
  hooks/                  Cross-feature hooks (only when used by 2+ features)
  types/                  Cross-feature types (feature types stay in the feature)
  utils/                  Pure helper functions (safe-url.ts: safeHref for untrusted links)
  styles/index.css        Tailwind entry and base layer
  test/                   Vitest setup and shared fixtures (auth-fixtures.ts)
```

### Changes from the initially suggested structure

| Suggested | Adopted | Reason |
|---|---|---|
| `services/endpoints/` | `features/<name>/api.ts` | Keeps a feature's API calls next to its types and UI; `services/` holds only shared infrastructure |
| — | `config/env.ts` | One validated place for environment variables (no `import.meta.env` scattered in code) |
| `stores/` | not created | Zustand is added only when required |
| — | `features/system/` | Backend connectivity is infrastructure-facing, separate from the dashboard page |

## Feature anatomy

```
features/<name>/
  api.ts            Functions calling apiClient; return typed data; no React
  types.ts          Request/response types mirroring backend schemas
  hooks/            State + effects (loading, errors, retries); no markup
  components/       Presentational components; receive data from hooks
  pages/            Route-level components composed from components
```

Data flow: **page → component → hook → api.ts → apiClient → backend**. Components never import Axios.

## Import rules

* Use the `@/` alias for cross-folder imports (`@/services/api-client`).
* `features/*` may import from `components`, `services`, `config`, `hooks`, `types`, `utils`.
* A feature imports another feature only through that feature's public components/hooks (e.g. the
  dashboard renders `system/components/BackendStatus`), never its internals like `api.ts`.
* `components/` and `services/` never import from `features/`.

## Error handling

`apiClient` rejects with `ApiError` (`kind`: `http | network | timeout | cancelled | unknown`, plus
`status`, `code`, `message`, `requestId`, `details`, `retryAfterSeconds`). `details` entries are
untyped records, because their keys depend on the error: use `fieldErrors` for validation errors, and a
feature's own checked readers for anything else (for example `features/conversations/errors.ts`).
`retryAfterSeconds` comes from a 429's `Retry-After` header, and is undefined when the header is absent
or the browser may not read it (a cross-origin API must list it in CORS `expose_headers`). The UI maps `kind`, `status` and `code` to
frontend-written messages and never shows the backend's `message`; the `requestId`, when present, is
shown as a support reference. Cancelled requests (component unmounted) are ignored.

A screen that throws while rendering is replaced by `components/common/RouteErrorPage`, a generic
message with reload and dashboard actions and no error details. The router has two error elements:
one inside `AppLayout`, which keeps the header, and one on the layout route itself.

## Streaming

`services/stream-client.ts` exports `streamRequest({ path, body, signal, idleTimeoutMs })`, an async
generator of raw SSE messages (`{ event, data, id }`). Axios cannot read a body incrementally in the
browser, so streams use `fetch`, with the same in-memory bearer token and `ApiError` shape as
`apiClient`, and no cookies (`credentials: 'omit'`).

* **401 before the stream starts:** one shared refresh, one retry; a failed refresh rethrows the 401.
  After a 200 the status cannot change, so an expiry mid-stream must arrive as a contract-defined event.
* **Cancel, timeout, network:** aborting the caller's signal ends the stream with kind `cancelled` and
  closes the connection; no bytes for `idleTimeoutMs` (default 30 s) gives `timeout`; a dropped
  connection gives `network`. Leaving the `for await` loop early also closes the connection.
* **No event schema here.** The client parses the SSE wire format only. Event names and payloads
  belong to the conversation API contract, which is not yet agreed, and are interpreted in the
  feature's `api.ts`.
* **Not used yet.** The backend's conversation API answers with plain JSON (replies are decided
  synchronously), so `features/conversations` uses `apiClient`. The stream client is kept for a later
  streaming phase.

## Conversations API

`features/conversations/api.ts` wraps the nine `/api/v1/conversations` endpoints and maps snake_case
responses to the camelCase types in `types.ts`. The backend contract it follows is summarised in
`docs/architecture/PHASE_1_3_STEP_1_FRONTEND_ARCHITECTURE_AUDIT.md` §5.

* **Ids are checked before a path is built.** Conversation and turn ids must be UUIDs; anything else
  (for example a crafted address-bar value) is refused with `ApiError` code `invalid_id`, which the UI
  treats like 404.
* **Idempotent sends.** `newClientMessageId()` is called once per message the user sends, and the same
  id is reused if that message is sent again. A network failure or timeout means the outcome is
  unknown (`isOutcomeUnknown`), not failed: resending either stores the message or returns 409
  `duplicate_message`, whose details (`readDuplicate`) name what was stored.
* **A message may get no reply.** While the assistant is disabled, `sendMessage` returns
  `turn: null` and `assistantMessage: null`. The UI never assumes or simulates a reply.
* **Long timeout for turn calls.** `sendMessage` and `retryTurn` wait up to
  `TURN_REQUEST_TIMEOUT_MS` (90 s), longer than the backend's turn deadline; every other call keeps
  the client's 15 s.
* **Frontend-written text.** `describeConversationError` covers every conversation error code and
  `describeTurnOutcome` every turn failure code; neither shows backend text or raw codes.

## Rendering untrusted content

Assistant replies and knowledge excerpts are untrusted. Render them only with
`components/common/SafeMarkdown`:

* raw HTML is dropped and only a fixed set of elements renders;
* links work only for absolute http(s) URLs (`utils/safe-url.ts`) and open with
  `rel="noopener noreferrer nofollow"`; anything else becomes plain text;
* images are never loaded (an image URL can leak data when it renders), only their alt text shows;
* headings are capped at h3/h4.

`dangerouslySetInnerHTML` is forbidden by the linter (`react/no-danger`). Do not add `rehype-raw`.

## Authentication

* **Tokens.** The access token lives only in memory (`services/auth-token.ts`). The refresh token is an
  HttpOnly cookie that JavaScript cannot read; the browser sends it to `/api/v1/auth/*` only. Nothing
  auth-related is written to localStorage or sessionStorage.
* **Cookie endpoints** use `authClient` (`services/auth-session.ts`): `withCredentials: true` and the
  `X-CSRF-Protection: 1` header. It has no refresh interceptor, so a failed refresh cannot loop.
* **Start-up.** `AuthProvider` calls `refreshSession()` once on mount to restore the session after a
  reload (`status: 'loading'` until it answers).
* **401 handling** (`services/api-client.ts`): on a 401 the client refreshes once and retries the
  request once. Concurrent 401s share one refresh promise; across tabs, `navigator.locks` serialises
  refreshes so two tabs never present the same refresh token (which the backend treats as theft).
  If the request was sent with an old token that another request already replaced, it just retries.
* **Expired session.** A refresh rejected with 401 emits `{type: 'expired'}`; `AuthProvider` switches
  to `anonymous` with `reason: 'expired'`, `ProtectedRoute` redirects to `/login`, and the login page
  says "Your session has expired". Network errors do not sign the user out.
* **Routing.** `<ProtectedRoute/>` redirects anonymous users to `/login` (remembering the path);
  `<ProtectedRoute permissions={['users.read']}/>` shows "Access denied" without the permissions.
  `useAuth().hasPermission(...)` hides buttons. **These are UX only; the backend authorizes every request.**
* **Local development.** Use `localhost` for both the frontend and `VITE_API_BASE_URL` (not
  `127.0.0.1`), or the browser treats them as different sites and drops the SameSite=Strict cookie.

## Accessibility and responsiveness

* Semantic landmarks (`header`, `main`, labelled `section`s), a skip link, visible focus styles.
* Async status uses `role="status"` + `aria-live="polite"`; colour is never the only signal.
* Mobile-first Tailwind utilities; content width capped at `max-w-5xl`.

## Testing

Vitest + Testing Library (jsdom). Tests sit next to the code (`*.test.ts(x)`). Mock at the
`features/<name>/api.ts` boundary, not Axios internals.
