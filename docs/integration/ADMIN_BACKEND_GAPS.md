# Platform administration: backend gaps

The administration brief asked for some screens that the backend cannot support yet. This document lists what is missing and what each gap blocks in the frontend. It also lists the smallest API change that would unblock each one.

None of these gaps was worked around in the frontend. Where a screen needed a missing capability, it says "not available" instead of computing or inventing the data.

- Frontend: `dsh-ai-brain-frontend`, based on `720b369`
- Backend checked: `dsh-ai-brain-backend` `main`, migrations `0001`–`0014`
- Date: 2026-12-30
- G1 updated 2027-01-01 for multi-factor authentication: backend branch `feature/admin-mfa` (`86e847a`, migration `0016`) and frontend branch `feature/mfa-sign-in`. Neither is merged or deployed yet. The other gaps were not checked again.

## What the frontend now uses

| Screen | Endpoints | Permission |
|---|---|---|
| Administration overview (`/admin`) | `GET /users` (read `total`, filtered by `is_active`), `GET /roles`, `GET /admin/usage/summary` | `users.read`; roles need `roles.read`, usage needs `usage.read` |
| Users (`/admin/users`) | `GET /users?page&page_size&search&is_active` | `users.read` |
| New user (`/admin/users/new`) | `POST /users`, `GET /roles` | `users.create` (+ `roles.read` to choose roles) |
| User details (`/admin/users/:id`) | `GET /users/{id}`, `PATCH /users/{id}` (profile fields and roles in **separate** requests), `PATCH /users/{id}/status` | `users.read`, `users.update`, `users.deactivate` |
| Reset a user's MFA (on the user details page) | `POST /users/{id}/mfa/reset` | `users.mfa_reset`, and an MFA-verified session of your own |
| Roles (`/admin/roles`, `/admin/roles/:name`) | `GET /roles`, `PUT /roles/{name}/permissions` | `roles.read`, `roles.manage` |

The UI hides and disables controls according to the backend's rules. This is only a convenience; the backend still enforces every rule on each request:
- Grant only roles whose permissions you hold.
- Manage only users whose permissions you hold.
- You cannot change your own roles or status.
- `super_admin`'s permissions are fixed.
- You cannot edit a role you hold.
- The last active super admin is protected.

`/auth/register` duplicates `POST /users`, and the frontend does not use it.

## Gaps

### G1. Multi-factor authentication: implemented, except adoption figures

The backend now supports authenticator-app codes (TOTP) with one-time recovery codes. It is mandatory for `super_admin`, `owner` and `admin`, and optional for everyone else.

**Supported by the frontend:**
- the code, recovery-code and first set-up steps at sign-in (QR code drawn in the browser, manual key, first code, recovery codes shown once);
- your own settings on the profile page: set up, change the authenticator app, new recovery codes, turn off when no role requires it;
- MFA status per user, and the administrative reset, on the user details page.

Against a backend without MFA, sign-in works as before, the profile card is hidden, and the user details page says "Not available on this platform yet".

**Still missing:** MFA adoption figures. The overview shows "Not available yet" for "Accounts using multi-factor authentication".

**Needed:** a filter or count of users with MFA enabled (`mfa_enabled` is already on `UserResponse`, but only for the users on the loaded page).

Details: [Phase 7 completion report](../architecture/PHASE_7_FRONTEND_MFA_COMPLETION_REPORT.md).

### G2. Websites: not a concept in this backend

The only "website" is `SourceType.WEBSITE`, a knowledge source the crawler reads. There is no entity for a website that the platform hosts or manages, and no link between users and websites.

**Blocked:**
- the website list and details;
- users assigned to a website;
- website-specific roles and assignments;
- the "total websites" figure.

**Needed:** a product decision on whether this platform is multi-website at all. If it is, a `websites` table plus website-scoped role assignments, which also changes how `require_permission` checks scope.

### G3. Role lifecycle: no create, rename, delete or deactivate

`roles.is_system` exists, but the only role endpoints are list and replace-permissions. Custom roles can only be created directly in the database. Roles have no active/inactive state.

**Blocked:** "Create role", editing a role's name or description, and role status. The UI marks each role as System or Custom using `is_system`.

**Needed:**
- `POST /roles` (name, description, permissions; the grant-only-what-you-hold rule applies);
- `PATCH /roles/{name}` (description; renaming only for non-system roles);
- `DELETE /roles/{name}`, refused while the role is assigned (`user_roles.role_id` is already `ON DELETE RESTRICT`);
- optionally `is_active`.

### G4. Users per role: no count and no filter

`GET /roles` has no user count. `GET /users` has no `role` filter.

**Blocked:** the "assigned users" count on roles, "users with this role" on the role page, and filtering the user list by role. Filtering client-side would only filter the page currently loaded, which would be wrong.

**Needed:** a `role` query parameter on `GET /users`, and `user_count` on `RoleResponse`.

### G5. Activity and security history: no read API for audit logs

Audit events are written (`audit_logs`, append-only since `0010`), but no endpoint reads them.

**Blocked:** "recent user activity" and most of the security overview: recent sign-ins, failed logins, role changes, deactivations. The overview shows the newest accounts instead, which is real data, and says the full history is unavailable.

**Needed:** `GET /audit/events` with paging and filters for event type, actor, target and date range. It needs a new permission, such as `audit.read`. It must exclude anything the audit details should not expose.

### G6. Permission catalogue: no endpoint

The permission codes and their descriptions (`PERMISSION_DESCRIPTIONS`) exist only in backend code and the `permissions` table.

**Effect:**
- The role editor lists the permissions that appear on any role. A permission held by no role cannot be shown.
- Grouping is by code prefix (`users.*` becomes "Users").
- Descriptions are not shown, because copying them into the frontend would drift from the backend.

**Needed:** `GET /permissions`, returning `[{ code, description, module? }]` and readable with `roles.read`.

### G7. User list sorting and statistics

`GET /users` always sorts by newest first. There's no sort by last sign-in, no filter for never signed in or unverified, and no aggregate endpoint.

**Effect:** the overview makes three `page_size=1` calls to read the totals.

**Needed (optional):**
- `sort` on `GET /users` (`created_at`, `last_login_at`, `name`);
- an `is_verified` filter;
- optionally `GET /users/stats`.

### G8. No concurrency check on role permission changes

`PUT /roles/{name}/permissions` replaces the whole list and carries no version.

**Effect:** if two administrators edit the same role at once, the second save silently reverts the first one's changes, for the permissions the second administrator holds.

**Needed:** an `ETag` / `If-Match`, or a `version` field, with a 409 on mismatch.

## Not a gap, but worth knowing

- **Stale permissions in the browser.** Permissions are read from the database on every request, but the frontend's copy comes from sign-in or the last token refresh. After any 403 on an administration action, the frontend refreshes the session, so its navigation and controls catch up with what the backend now allows.
- **Self-edits and roles.** The backend refuses a `PATCH /users/{id}` on your own account if the body contains `roles`, even unchanged ones. The frontend therefore sends profile fields and roles in separate requests.
- **The meaning of a 409.** It is either "email already exists" (profile or create) or "last active super admin" (roles or status). The frontend tells them apart by which action was taken, not by the backend's message.
