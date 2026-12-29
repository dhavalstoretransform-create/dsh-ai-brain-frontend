import type { ReactNode } from 'react'
import { SafeMarkdown } from '@/components/common/SafeMarkdown'
import { formatDateTime } from '@/utils/format-time'
import type { Message } from '../types'

const bubble = {
  user: 'rounded-2xl rounded-br-sm bg-indigo-600 px-4 py-2.5 text-sm text-white',
  assistant: 'rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-4 py-3 text-sm text-slate-800 shadow-sm',
}

/** Bubble frame shared by stored and pending messages. Sender is announced by the label. */
export function BubbleFrame({
  role,
  children,
  footer,
  muted = false,
  flagged = false,
}: {
  role: Message['role']
  children: ReactNode
  footer?: ReactNode
  /** Still sending: shown slightly faded. */
  muted?: boolean
  /** Not stored, or not known to be stored: outlined so it stands apart from stored messages. */
  flagged?: boolean
}) {
  return (
    <li className={role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
      <article
        aria-label={role === 'user' ? 'You' : 'Assistant'}
        className={`max-w-[85%] sm:max-w-[75%] ${bubble[role]} ${muted ? 'opacity-80' : ''} ${flagged ? 'ring-2 ring-amber-400 ring-offset-2' : ''}`}
      >
        {children}
        {footer}
      </article>
    </li>
  )
}

/**
 * A message the backend stored. User text is plain text (never parsed); assistant text goes through
 * SafeMarkdown. Only content, sender and time are shown: no ids or other metadata.
 */
export function MessageBubble({ message, note }: { message: Message; note?: string | null }) {
  const isUser = message.role === 'user'
  return (
    <BubbleFrame
      role={message.role}
      footer={
        <p className={`mt-1 flex flex-wrap items-center gap-x-1.5 text-[11px] ${isUser ? 'text-indigo-100' : 'text-slate-500'}`}>
          <time dateTime={message.createdAt}>{formatDateTime(message.createdAt)}</time>
          {note && (
            <>
              <span aria-hidden="true">·</span>
              <span>{note}</span>
            </>
          )}
        </p>
      }
    >
      {isUser ? (
        <p className="break-words whitespace-pre-wrap">{message.content}</p>
      ) : (
        <SafeMarkdown>{message.content}</SafeMarkdown>
      )}
    </BubbleFrame>
  )
}
