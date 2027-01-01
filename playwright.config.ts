import { resolve } from 'node:path'
import { defineConfig } from '@playwright/test'
import { API_PORT, API_URL, APP_PORT, APP_URL, E2E_PASSWORD } from './e2e/fixtures.ts'

/**
 * End-to-end tests: the real frontend (Vite) against the real backend (FastAPI) on a
 * throwaway local PostgreSQL database. See docs/integration/AUTHENTICATION_INTEGRATION_TESTING.md.
 *
 * The backend is started by `scripts/e2e_server.py` in the backend repository, which refuses
 * any database that is not local and named "*_e2e_test" (never Neon), recreates it, and seeds
 * one account per role. Ports differ from the usual dev servers so both can run at once.
 */
const backendDir = resolve(process.env.E2E_BACKEND_DIR ?? '../DSH-AI-BRAIN-BACKEND')
const backendPython =
  process.env.E2E_BACKEND_PYTHON ??
  resolve(backendDir, process.platform === 'win32' ? 'venv/Scripts/python.exe' : 'venv/bin/python')

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  globalSetup: './e2e/global-setup.ts',
  // One shared database and rate limiter: run tests one at a time, in order.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 30_000,
  reporter: [['list']],
  use: {
    baseURL: APP_URL,
    // Uses the installed Google Chrome; set E2E_BROWSER_CHANNEL=msedge, or '' for Playwright's Chromium.
    channel: process.env.E2E_BROWSER_CHANNEL ?? 'chrome',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: `"${backendPython}" -m scripts.e2e_server --port ${API_PORT} --cors-origin ${APP_URL}`,
      cwd: backendDir,
      url: `http://127.0.0.1:${API_PORT}/api/v1/health`,
      env: { E2E_USER_PASSWORD: E2E_PASSWORD },
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'pipe',
    },
    {
      // --bypass-lock: allows this alongside a developer's own `npm run dev` on port 5173.
      command: `npx vite --port ${APP_PORT} --strictPort --bypass-lock`,
      url: APP_URL,
      // Process environment wins over .env.local, so the app talks to the E2E backend only.
      env: { VITE_API_BASE_URL: API_URL },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
})
