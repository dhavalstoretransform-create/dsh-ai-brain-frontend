import type { Conversation } from './types'

export const UNTITLED = 'Untitled conversation'

/** The title to show: the stored one, or a fixed placeholder (the backend generates no titles). */
export function conversationTitle(conversation: Pick<Conversation, 'title'>): string {
  return conversation.title?.trim() || UNTITLED
}
