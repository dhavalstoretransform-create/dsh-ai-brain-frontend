import { useLocation, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { StatePanel } from '../components/ConversationStates'
import { ChatIcon } from '../components/icons'
import { type ConversationsNotice, useConversationsContext } from '../context'

const NOTICES: Record<ConversationsNotice, string> = {
  deleted: 'The conversation was deleted.',
  already_deleted: 'That conversation had already been deleted.',
}

function readNotice(state: unknown): ConversationsNotice | null {
  if (typeof state !== 'object' || state === null) return null
  const notice = (state as { notice?: unknown }).notice
  return notice === 'deleted' || notice === 'already_deleted' ? notice : null
}

/** `/conversations`: nothing selected yet. Offers to start one when the user has none. */
export function ConversationIndexPage() {
  const { list } = useConversationsContext()
  const location = useLocation()
  const navigate = useNavigate()
  const notice = readNotice(location.state)

  async function handleCreate() {
    const conversation = await list.create()
    if (conversation) navigate(`/conversations/${conversation.id}`)
  }

  const empty = list.status === 'ready' && list.items.length === 0

  return (
    <div className="flex h-full flex-col">
      <p role="status" className="min-h-0 px-4 pt-4 empty:hidden sm:px-6">
        {notice && (
          <span className="block rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{NOTICES[notice]}</span>
        )}
      </p>
      <div className="min-h-0 flex-1">
        {empty ? (
          <StatePanel
            title="No conversations yet"
            icon={<ChatIcon />}
            action={
              <Button onClick={handleCreate} disabled={list.creating}>
                {list.creating ? 'Creating…' : 'Start a conversation'}
              </Button>
            }
          >
            <p>Your conversations are visible only to you.</p>
          </StatePanel>
        ) : (
          <StatePanel title="Select a conversation" icon={<ChatIcon />}>
            <p>Choose a conversation from the list, or start a new one.</p>
          </StatePanel>
        )}
      </div>
    </div>
  )
}
