# DSH AI Brain – Frontend

React + TypeScript web client for **DSH AI Brain – Attachment OS**.

It communicates only with the DSH AI Brain backend API (separate repository `DSH-AI-BRAIN-BACKEND`)
and contains no credentials.

## Stack

React 19 · TypeScript (strict) · Vite 8 · Tailwind CSS 4 · React Router 7 · Axios · Vitest + Testing Library · oxlint

## Setup

Requires Node.js 22+.

```powershell
npm install
Copy-Item .env.example .env.local     # set VITE_API_BASE_URL if the backend is not on localhost:8000
```

## Run

Start the backend first (see its README), then:

```powershell
npm run dev        # http://localhost:5173
```

The dashboard shows the backend connection status from `GET /api/v1/health`.
The dev server always uses port 5173, because that origin is allow-listed in the backend's `CORS_ORIGINS`.

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Dev server with HMR |
| `npm run build` | Type-check and production build to `dist/` |
| `npm run preview` | Serve the production build |
| `npm run typecheck` | TypeScript only |
| `npm run lint` | oxlint |
| `npm test` / `npm run test:watch` | Vitest |

## Configuration

| Variable | Example | Notes |
|---|---|---|
| `VITE_API_BASE_URL` | `http://localhost:8000` | Backend origin without `/api/v1`, or `/api` in production (same-origin; `vercel.json` proxies `/api/*` to the backend). Public value: never put secrets in `VITE_*` variables. |

## Documentation

* [Frontend architecture](docs/FRONTEND_ARCHITECTURE.md)
* [Development guidelines](docs/DEVELOPMENT_GUIDELINES.md)
* API contract and security model: see `docs/` in the backend repository.
