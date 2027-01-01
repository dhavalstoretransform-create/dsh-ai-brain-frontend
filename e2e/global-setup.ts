import { enrollByApi, E2E_ADMIN_TOKEN, USERS } from './fixtures.ts'

/**
 * Runs once, after the servers have started: the seeded super admin sets up MFA and its access token is
 * passed to the tests (in this process's environment only), so they can create their own accounts.
 */
export default async function globalSetup(): Promise<void> {
  process.env[E2E_ADMIN_TOKEN] = (await enrollByApi(USERS.super_admin)).token
}
