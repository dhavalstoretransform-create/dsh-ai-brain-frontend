import { NavLink, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { formatDateTime, formatRelativeTime } from '@/utils/format-time'
import { describeConversationError } from '../errors'
import type { ConversationList } from '../hooks/useConversationList'
import { conversationTitle } from '../display'
import type { Conversation } from '../types'
import { ConversationErrorState, ConversationListSkeleton, InlineError } from './ConversationStates'

function activityLine(conversation: Conversation): { text: string; iso: string } {
  if (conversation.lastMessageAt) {
    return { text: formatRelativeTime(conversation.lastMessageAt), iso: conversation.lastMessageAt }
  }
  return { text: `Created ${formatRelativeTime(conversation.createdAt)}`, iso: conversation.createdAt }
}

export function ConversationItem({ conversation }: { conversation: Conversation }) {
  const activity = activityLine(conversation)
  const count = conversation.messageCount
  return (
    <li>
      <NavLink
        to={`/conversations/${conversation.id}`}
        className={({ isActive }) =>
          `block h-14 rounded-md px-3 py-2.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-600 ${
            isActive ? 'bg-indigo-50 text-indigo-900' : 'text-slate-700 hover:bg-slate-100'
          }`
        }
      >
        <span className={`block truncate text-sm font-medium ${conversation.title ? '' : 'italic'}`}>
          {conversationTitle(conversation)}
        </span>
        <span className="mt-0.5 flex gap-1.5 text-xs text-slate-500">
          <time dateTime={activity.iso} title={formatDateTime(activity.iso)}>
            {activity.text}
          </time>
          <span aria-hidden="true">·</span>
          <span>{count === 1 ? '1 message' : `${count} messages`}</span>
        </span>
      </NavLink>
    </li>
  )
}

/**
 * The left column: a new-conversation action and the user's conversations, with loading, empty
 * and error states. The selected conversation is marked by its route (`aria-current="page"`).
 */
export function ConversationSidebar({ list }: { list: ConversationList }) {
  const navigate = useNavigate()

  async function handleCreate() {
    const conversation = await list.create()
    if (conversation) navigate(`/conversations/${conversation.id}`)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-3 border-b border-slate-200 px-4 py-4">
        <h2 className="text-sm font-semibold text-slate-900">Conversations</h2>
        <Button
          className="w-full whitespace-nowrap"
          onClick={handleCreate}
          disabled={list.creating}
          aria-busy={list.creating || undefined}
        >
          {list.creating ? (
            'Creating…'
          ) : (
            <>
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="mr-1 size-4">
                <path d="M10.75 4.75a.75.75 0 0 0-1.5 0v4.5h-4.5a.75.75 0 0 0 0 1.5h4.5v4.5a.75.75 0 0 0 1.5 0v-4.5h4.5a.75.75 0 0 0 0-1.5h-4.5v-4.5Z" />
              </svg>
              New conversation
            </>
          )}
        </Button>
      </div>

      {list.createError != null && (
        <div className="px-4 pt-3">
          <InlineError onDismiss={list.clearCreateError}>
            The conversation could not be created. {describeConversationError(list.createError)}
          </InlineError>
        </div>
      )}

      <nav aria-label="Conversation history" className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {list.status === 'loading' && <ConversationListSkeleton />}

        {list.status === 'error' && <ConversationErrorState scope="list" error={list.error} onRetry={list.reload} />}

        {list.status === 'ready' && list.items.length === 0 && (
          <p className="px-3 py-6 text-center text-sm text-slate-500">No conversations yet.</p>
        )}

        {list.status === 'ready' && list.items.length > 0 && (
          <>
            <ul className="space-y-1">
              {list.items.map((conversation) => (
                <ConversationItem key={conversation.id} conversation={conversation} />
              ))}
            </ul>
            {list.loadMoreError != null && (
              <div className="mt-2 px-1">
                <InlineError>More conversations could not be loaded. {describeConversationError(list.loadMoreError)}</InlineError>
              </div>
            )}
            {list.hasMore && (
              <div className="px-1 pt-2">
                <Button variant="secondary" className="w-full" onClick={list.loadMore} disabled={list.loadingMore}>
                  {list.loadingMore ? 'Loading…' : 'Load more'}
                </Button>
              </div>
            )}
          </>
        )}
      </nav>
    </div>
  )
}
