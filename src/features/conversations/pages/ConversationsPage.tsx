import { Outlet, useLocation } from 'react-router-dom'
import { SidebarLayout } from '@/components/layout/SidebarLayout'
import { ConversationSidebar } from '../components/ConversationSidebar'
import type { ConversationsContext } from '../context'
import { useCapabilities } from '../hooks/useCapabilities'
import { useConversationList } from '../hooks/useConversationList'

/**
 * `/conversations/*`: the conversation list beside the selected conversation (a drawer on small
 * screens, closed again whenever the address changes). The list loads once and stays while the
 * user moves between conversations. Capabilities likewise load once here, not per conversation.
 */
export function ConversationsPage() {
  const list = useConversationList()
  const capabilities = useCapabilities()
  const location = useLocation()

  return (
    <SidebarLayout sidebarLabel="Conversations" sidebar={<ConversationSidebar list={list} />} closeKey={location.pathname}>
      <div className="h-full min-h-0 overflow-hidden bg-slate-50">
        <Outlet context={{ list, capabilities } satisfies ConversationsContext} />
      </div>
    </SidebarLayout>
  )
}
