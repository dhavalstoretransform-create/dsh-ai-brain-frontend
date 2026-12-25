# Frontend Development Guidelines

## Workflow

```powershell
npm install
npm run typecheck ; npm run lint ; npm test ; npm run build
```

All must pass before a change is merged.

## Rules

1. **Feature-based structure.** New product areas go in `src/features/<name>/` (see FRONTEND_ARCHITECTURE.md).
2. **No API calls in components.** Calls live in `features/<name>/api.ts` and use `apiClient`. Never import Axios elsewhere.
3. **No hard-coded URLs.** The backend origin comes from `env.apiBaseUrl`; paths are relative to `/api/v1`.
4. **Strict types.** `strict` and `noUncheckedIndexedAccess` are on. No `any`; use `unknown` and narrow. Mirror backend schemas in `types.ts`.
5. **Logic out of markup.** State, effects and data shaping go in hooks; components render.
6. **Small components.** Split a component when it passes ~150 lines or does more than one job.
7. **Reuse before re-creating.** Check `components/ui` first; promote a component there once two features need it.
8. **Errors.** Handle `ApiError` from hooks. Show only frontend-written messages, chosen from its `kind`, `status` and `code`; never the backend's `message` or raw exception text. The `requestId` may be shown as a reference. Rendering failures fall through to the route error screen (`RouteErrorPage`), which shows no details.
9. **Accessibility.** Every control has an accessible name; dynamic status uses `role="status"`; keyboard focus is visible.
10. **State.** Local state → lift up → React context. Add Zustand only when shared client state outgrows context.
11. **Untrusted content.** Render assistant replies and other generated or user-supplied text with `SafeMarkdown`, or as plain text. Build links from untrusted URLs only through `safeHref`. Never use `dangerouslySetInnerHTML` (lint error) and never store message text in localStorage, sessionStorage or logs.

## Environment variables

* Only `VITE_*` variables reach the browser, and they are **public**. Never put secrets, API keys or database URLs in them.
* Declare each new variable in `src/vite-env.d.ts`, read it in `src/config/env.ts`, document it in `.env.example`.
* Local values go in `.env.local` (git-ignored).

## Testing

* Co-locate tests: `Thing.tsx` → `Thing.test.tsx`.
* Query by role/label/text as a user would; avoid test ids unless necessary.
* Mock at the feature `api.ts` boundary.
* Tests that need a real HTTP server are named `*.server.test.ts`, start with `// @vitest-environment node`, and are type-checked by `tsconfig.node-tests.json` (the only project, besides config and E2E, with Node types).

## Dependencies

Add a package only when it removes real complexity; prefer the platform and existing libraries.

## Git

This directory is its own repository. Do not create a repository in a parent folder. Never commit `.env*` files except `.env.example`.
