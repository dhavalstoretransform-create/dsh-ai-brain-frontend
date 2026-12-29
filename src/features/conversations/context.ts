import { useOutletContext } from 'react-router-dom'
import type { ConversationList } from './hooks/useConversationList'

export interface ConversationsContext {
  list: ConversationList
}

/** For the child routes: the list shared with the sidebar, so a delete or create shows at once. */
export function useConversationsContext(): ConversationsContext {
  return useOutletContext<ConversationsContext>()
}

/** Deletion results passed to the index route through navigation state. */
export type ConversationsNotice = 'deleted' | 'already_deleted'
