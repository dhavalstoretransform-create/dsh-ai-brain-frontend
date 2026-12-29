import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { ApiError } from '@/services/api-error'
import { type ErrorKind, classifyError, describeConversationError } from '../errors'
import { WarningIcon } from './icons'

interface StatePanelProps {
  title: string
  children?: ReactNode
  action?: ReactNode
  tone?: 'neutral' | 'error'
  icon?: ReactNode
}

/** A centred message for a whole area: empty, nothing selected, not found, failed to load… */
export function StatePanel({ title, children, action, tone = 'neutral', icon }: StatePanelProps) {
  return (
    <div
      role={tone === 'error' ? 'alert' : undefined}
      className="flex h-full min-h-60 flex-col items-center justify-center px-6 py-12 text-center"
    >
      {icon && (
        <div
          aria-hidden="true"
          className={`mb-4 flex size-12 items-center justify-center rounded-full ${
            tone === 'error' ? 'bg-red-50 text-red-600' : 'bg-indigo-50 text-indigo-600'
          }`}
        >
          {icon}
        </div>
      )}
      <h2 className="text-base font-semibold text-slate-900">{title}</h2>
      {children && <div className="mt-1 max-w-sm text-sm text-slate-600">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

const TITLES: Record<ErrorKind, string> = {
  not_found: 'Conversation not found',
  session: 'Your session has ended',
  forbidden: 'No access to conversations',
  connection: 'Cannot connect',
  other: 'Something went wrong',
}

interface ErrorStateProps {
  error: unknown
  onRetry?: () => void
  /** Where "not found" offers to go; omit to offer no link. */
  backTo?: string
  /**
   * `list`: the conversation list failed. A 404 there means the server has no conversation
   * endpoints (not a missing conversation), so it gets its own wording.
   */
  scope?: 'conversation' | 'list'
}

/** The error state for an area that failed to load. Text is frontend-written; backend text never shows. */
export function ConversationErrorState({ error, onRetry, backTo, scope = 'conversation' }: ErrorStateProps) {
  const kind = classifyError(error)
  if (scope === 'list' && kind === 'not_found') {
    return (
      <StatePanel tone="error" title="Conversations are unavailable" icon={<WarningIcon />}>
        <p>This server does not offer conversations yet.</p>
      </StatePanel>
    )
  }
  let action: ReactNode = null
  if (kind === 'not_found' && backTo) {
    action = (
      <Link to={backTo} className="text-sm font-medium text-indigo-600 hover:text-indigo-500">
        Back to conversations
      </Link>
    )
  } else if (kind === 'session') {
    action = (
      <Link to="/login" className="text-sm font-medium text-indigo-600 hover:text-indigo-500">
        Sign in again
      </Link>
    )
  } else if ((kind === 'connection' || kind === 'other') && onRetry) {
    action = (
      <Button variant="secondary" onClick={onRetry}>
        Try again
      </Button>
    )
  }
  const requestId = error instanceof ApiError ? error.requestId : undefined
  return (
    <StatePanel tone="error" title={TITLES[kind]} icon={<WarningIcon />} action={action}>
      <p>{describeConversationError(error)}</p>
      {requestId && kind === 'other' && <p className="mt-1 text-xs text-slate-500">Reference: {requestId}</p>}
    </StatePanel>
  )
}

/** An inline, dismissible failure message (failed creation, failed "load more"). */
export function InlineError({ children, onDismiss }: { children: ReactNode; onDismiss?: () => void }) {
  return (
    <div role="alert" className="flex items-start gap-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
      <p className="min-w-0 flex-1">{children}</p>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="shrink-0 rounded font-medium text-red-700 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-red-600"
        >
          Dismiss
        </button>
      )}
    </div>
  )
}

/** Placeholder rows with the same height as real ones, so nothing jumps when the list arrives. */
export function ConversationListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div>
      <span role="status" className="sr-only">
        Loading conversations
      </span>
      <ul aria-hidden="true" className="space-y-1">
        {Array.from({ length: rows }, (_, index) => (
          <li key={index} className="h-14 animate-pulse rounded-md px-3 py-2.5">
            <div className="h-3.5 w-3/4 rounded bg-slate-200" />
            <div className="mt-2 h-3 w-1/3 rounded bg-slate-100" />
          </li>
        ))}
      </ul>
    </div>
  )
}

export function ConversationSkeleton() {
  return (
    <div className="flex h-full flex-col">
      <span role="status" className="sr-only">
        Loading conversation
      </span>
      <div aria-hidden="true" className="h-[4.5rem] animate-pulse border-b border-slate-200 bg-white px-4 py-4 sm:px-6">
        <div className="h-4 w-48 rounded bg-slate-200" />
        <div className="mt-2 h-3 w-32 rounded bg-slate-100" />
      </div>
      <div aria-hidden="true" className="flex-1 animate-pulse space-y-4 px-4 py-6 sm:px-6">
        <div className="ml-auto h-10 w-1/2 rounded-lg bg-slate-200" />
        <div className="h-16 w-2/3 rounded-lg bg-slate-100" />
        <div className="ml-auto h-10 w-2/5 rounded-lg bg-slate-200" />
      </div>
    </div>
  )
}
