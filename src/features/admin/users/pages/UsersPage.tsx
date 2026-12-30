import { useEffect, useId, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { EmptyState } from '@/components/ui/EmptyState'
import { ErrorState } from '@/components/ui/ErrorState'
import { Input } from '@/components/ui/Input'
import { PageHeader } from '@/components/ui/PageHeader'
import { Pagination } from '@/components/ui/Pagination'
import { Select } from '@/components/ui/Select'
import { Spinner } from '@/components/ui/Spinner'
import { useAuth } from '@/features/authentication/auth-context'
import { useResource } from '@/hooks/useResource'
import { formatDate, formatRelativeTime } from '@/utils/format-time'
import { describeAdminError } from '../../errors'
import { fullName } from '../../format'
import { USERS_PAGE_SIZE, listUsers } from '../api'
import { RoleBadges, StatusBadge } from '../components/UserBadges'

type StatusFilter = 'all' | 'active' | 'inactive'
const SEARCH_DELAY_MS = 300

function readPage(value: string | null): number {
  const page = Number(value)
  return Number.isSafeInteger(page) && page >= 1 && page <= 10_000 ? page : 1
}

function readStatus(value: string | null): StatusFilter {
  return value === 'active' || value === 'inactive' ? value : 'all'
}

/** All user accounts (users.read). Search, status and page live in the URL, so Back restores them. */
export function UsersPage() {
  const { hasPermission } = useAuth()
  const [params, setParams] = useSearchParams()
  const page = readPage(params.get('page'))
  const search = (params.get('q') ?? '').trim().slice(0, 100)
  const status = readStatus(params.get('status'))
  const [draft, setDraft] = useState(search)
  const searchId = useId()
  const statusId = useId()

  function update(changes: { q?: string; status?: StatusFilter; page?: number }) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        const set = (key: string, value: string | undefined) => (value ? next.set(key, value) : next.delete(key))
        if ('q' in changes) set('q', changes.q)
        if ('status' in changes) set('status', changes.status === 'all' ? undefined : changes.status)
        set('page', changes.page && changes.page > 1 ? String(changes.page) : undefined)
        return next
      },
      { replace: 'q' in changes },
    )
  }

  // Typing searches after a short pause; the request runs on the server. The timer calls the latest
  // `update`, so a filter changed meanwhile is not overwritten.
  const updateRef = useRef(update)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => {
    updateRef.current = update
  })
  useEffect(() => () => clearTimeout(timer.current), [])

  function onSearchChange(value: string) {
    setDraft(value)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      if (value.trim() !== search) updateRef.current({ q: value.trim() })
    }, SEARCH_DELAY_MS)
  }

  // Back and Forward change the search in the URL: show it in the box (adjusting state while rendering).
  const [shownSearch, setShownSearch] = useState(search)
  if (shownSearch !== search) {
    setShownSearch(search)
    if (draft.trim() !== search) setDraft(search)
  }

  const { state, reload } = useResource(
    (signal) =>
      listUsers(
        {
          page,
          pageSize: USERS_PAGE_SIZE,
          search: search || undefined,
          isActive: status === 'all' ? undefined : status === 'active',
        },
        signal,
      ),
    `${page}|${search}|${status}`,
  )
  const data = state.data
  const filtered = search !== '' || status !== 'all'

  return (
    <div className="space-y-6">
      <PageHeader
        title="Users"
        description="Accounts on the platform. You can only manage users whose permissions you also hold."
        actions={
          hasPermission('users.create') && (
            <Link
              to="/admin/users/new"
              className="inline-flex items-center rounded-md bg-indigo-600 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              New user
            </Link>
          )
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <label htmlFor={searchId} className="mb-1 block text-sm font-medium text-slate-700">
            Search
          </label>
          <Input
            id={searchId}
            type="search"
            value={draft}
            maxLength={100}
            placeholder="Name or email"
            onChange={(event) => onSearchChange(event.target.value)}
          />
        </div>
        <div className="sm:w-48">
          <label htmlFor={statusId} className="mb-1 block text-sm font-medium text-slate-700">
            Status
          </label>
          <Select id={statusId} value={status} onChange={(event) => update({ status: event.target.value as StatusFilter })}>
            <option value="all">All</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </Select>
        </div>
      </div>

      {state.status === 'loading' && data === null && <Spinner label="Loading users" />}
      {state.status === 'error' && (
        <ErrorState
          message={describeAdminError(state.error, 'load-users')}
          onRetry={state.error.status === 403 ? undefined : reload}
        />
      )}

      {data && data.items.length === 0 && (
        <EmptyState
          title={data.total > 0 ? 'No users on this page' : filtered ? 'No users match these filters' : 'No users yet'}
          action={
            data.total > 0 ? (
              <button type="button" className="text-sm font-medium text-indigo-700" onClick={() => update({ page: 1 })}>
                Go to the first page
              </button>
            ) : filtered ? (
              <button
                type="button"
                className="text-sm font-medium text-indigo-700"
                onClick={() => {
                  clearTimeout(timer.current)
                  setDraft('')
                  update({ q: undefined, status: 'all' })
                }}
              >
                Clear filters
              </button>
            ) : undefined
          }
        />
      )}

      {data && data.items.length > 0 && (
        <div className="space-y-4">
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="min-w-full divide-y divide-slate-200 text-sm" aria-busy={state.status === 'loading'}>
              <caption className="sr-only">Users</caption>
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-3">Name</th>
                  <th scope="col" className="px-4 py-3">Roles</th>
                  <th scope="col" className="hidden px-4 py-3 sm:table-cell">Status</th>
                  <th scope="col" className="hidden px-4 py-3 md:table-cell">Last sign-in</th>
                  <th scope="col" className="hidden px-4 py-3 lg:table-cell">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((user) => (
                  <tr key={user.id} className="hover:bg-slate-50">
                    <td className="max-w-xs px-4 py-3">
                      <Link to={`/admin/users/${encodeURIComponent(user.id)}`} className="font-medium text-indigo-700 hover:underline">
                        {fullName(user)}
                      </Link>
                      <p className="truncate text-slate-500">{user.email}</p>
                      {/* Small screens: the status column is hidden, so show it here. */}
                      <div className="mt-1 sm:hidden">
                        <StatusBadge active={user.isActive} />
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <RoleBadges roles={user.roles} />
                    </td>
                    <td className="hidden px-4 py-3 sm:table-cell">
                      <StatusBadge active={user.isActive} />
                    </td>
                    <td className="hidden whitespace-nowrap px-4 py-3 text-slate-600 md:table-cell">
                      {user.lastLoginAt ? formatRelativeTime(user.lastLoginAt) : 'Never'}
                    </td>
                    <td className="hidden whitespace-nowrap px-4 py-3 text-slate-600 lg:table-cell">{formatDate(user.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={data.page}
            pageSize={data.pageSize}
            total={data.total}
            noun="users"
            onChange={(next) => update({ page: next })}
            disabled={state.status === 'loading'}
          />
        </div>
      )}
    </div>
  )
}
