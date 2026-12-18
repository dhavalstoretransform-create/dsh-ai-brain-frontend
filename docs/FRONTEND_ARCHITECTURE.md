# Frontend Architecture

React 19 + TypeScript (strict) + Vite, styled with Tailwind CSS 4, routed with React Router 7,
HTTP via Axios. Zustand is **not** installed: add it only when state must be shared across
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
    api-client.ts         Single Axios instance: base URL + /api/v1, timeout, auth header, error normalisation
    api-error.ts          ApiError type + toApiError(): every failure becomes one shape
    auth-token.ts         In-memory access token holder
  components/             Reusable, feature-agnostic UI
    ui/                   Primitives (Button, ...): styling + accessibility, no data fetching
    layout/               Page chrome (AppLayout: header, skip link, <main>)
    common/               Shared screens (NotFoundPage, ...)
  features/               One folder per product area; owns its UI, hooks, API calls and types
    system/               Backend connectivity: api.ts, types.ts, hooks/useBackendHealth, components/BackendStatus
    authentication/       Auth context, ProtectedRoute guard, LoginPage, Role/AuthUser types
    dashboard/            Landing page
    chat/ knowledge/ agents/ settings/   Reserved for upcoming stages
  hooks/                  Cross-feature hooks (only when used by 2+ features)
  types/                  Cross-feature types (feature types stay in the feature)
  utils/                  Pure helper functions
  styles/index.css        Tailwind entry and base layer
  test/setup.ts           Vitest + Testing Library setup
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
`status`, `code`, `message`, `requestId`, `details`). UI shows `message` and, when present, the
`requestId` as a support reference. Cancelled requests (component unmounted) are ignored.

## Authentication-aware routing

* `AuthProvider` holds `{ status: 'loading' | 'anonymous' | 'authenticated', user }`.
* `<ProtectedRoute/>` redirects anonymous users to `/login` (remembering the original path);
  `<ProtectedRoute roles={['admin']}/>` shows "Access denied" for users lacking the role.
* Guards are for user experience only; the backend authorizes every request.
* Access tokens are kept in memory (`services/auth-token.ts`), never in localStorage. The refresh
  token will be an httpOnly cookie set by the backend.

## Accessibility and responsiveness

* Semantic landmarks (`header`, `main`, labelled `section`s), a skip link, visible focus styles.
* Async status uses `role="status"` + `aria-live="polite"`; colour is never the only signal.
* Mobile-first Tailwind utilities; content width capped at `max-w-5xl`.

## Testing

Vitest + Testing Library (jsdom). Tests sit next to the code (`*.test.ts(x)`). Mock at the
`features/<name>/api.ts` boundary, not Axios internals.
