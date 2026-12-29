import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { IconButton } from '@/components/ui/IconButton'
import { formatDate, formatDateTime, formatRelativeTime } from '@/utils/format-time'
import { CapabilitiesNotice } from '../components/CapabilitiesNotice'
import { ConversationErrorState, ConversationSkeleton } from '../components/ConversationStates'
import { DeleteConversationDialog, type DeleteOutcome } from '../components/DeleteConversationDialog'
import { MessageComposer } from '../components/MessageComposer'
import { MessageList } from '../components/MessageList'
import { RestoreNotice } from '../components/MessageStatus'
import { type ConversationsNotice, useConversationsContext } from '../context'
import { conversationTitle } from '../display'
import { type DuplicateRef, type TurnRef, classifyError } from '../errors'
import { useConversation } from '../hooks/useConversation'
import { storedMessages, useMessageSender } from '../hooks/useMessageSender'
import { useTurns } from '../hooks/useTurns'
import type { Conversation, Message, SendMessageResult } from '../types'

function ConversationHeader({ conversation, onDelete }: { conversation: Conversation; onDelete: () => void }) {
  const activity = conversation.lastMessageAt ?? conversation.createdAt
  return (
    <header className="flex h-[4.5rem] shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-4 sm:px-6">
      <div className="min-w-0 flex-1">
        <h1 className={`truncate text-base font-semibold text-slate-900 ${conversation.title ? '' : 'italic'}`}>
          {conversationTitle(conversation)}
        </h1>
        <p className="truncate text-xs text-slate-500">
          {conversation.lastMessageAt ? 'Last activity ' : 'Created '}
          <time dateTime={activity} title={formatDateTime(activity)}>
            {formatRelativeTime(activity)}
          </time>
          <span aria-hidden="true"> · </span>
          Kept until{' '}
          <time dateTime={conversation.expiresAt} title={formatDateTime(conversation.expiresAt)}>
            {formatDate(conversation.expiresAt)}
          </time>
        </p>
      </div>
      <IconButton label="Delete conversation" onClick={onDelete} className="hover:bg-red-50 hover:text-red-700">
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="size-5">
          <path
            fillRule="evenodd"
            d="M8.75 1A2.75 2.75 0 0 0 6 3.75v.44c-.8.08-1.58.18-2.37.3a.75.75 0 1 0 .22 1.49l.15-.03.84 10.08A2.75 2.75 0 0 0 7.58 18.5h4.84a2.75 2.75 0 0 0 2.74-2.47l.84-10.08.15.03a.75.75 0 1 0 .22-1.49c-.79-.12-1.57-.22-2.37-.3v-.44A2.75 2.75 0 0 0 11.25 1h-2.5ZM10 4c.84 0 1.67.03 2.5.08v-.33c0-.69-.56-1.25-1.25-1.25h-2.5c-.69 0-1.25.56-1.25 1.25v.33C8.33 4.03 9.16 4 10 4ZM8.58 7.72a.75.75 0 0 0-1.5.06l.3 7.5a.75.75 0 1 0 1.5-.06l-.3-7.5Zm4.34.06a.75.75 0 1 0-1.5-.06l-.3 7.5a.75.75 0 1 0 1.5.06l.3-7.5Z"
            clipRule="evenodd"
          />
        </svg>
      </IconButton>
    </header>
  )
}

/**
 * `/conversations/:conversationId`: one conversation's history, the composer, and delete. Keyed by
 * id so the draft and unconfirmed messages never carry over to another conversation.
 */
export function ConversationDetailPage() {
  const { conversationId = '' } = useParams()
  return <ConversationScreen key={conversationId} conversationId={conversationId} />
}

/**
 * A conversation that is not found (deleted, expired, another user's, or a malformed id: all look
 * the same) is also dropped from the sidebar list.
 */
function ConversationScreen({ conversationId }: { conversationId: string }) {
  const { list, capabilities } = useConversationsContext()
  const navigate = useNavigate()
  const view = useConversation(conversationId)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [draft, setDraft] = useState('')
  const [repliesUnavailable, setRepliesUnavailable] = useState(false)
  // A send or reply action was refused with 403 (already shown as an alert on that message or turn).
  const [forbiddenSeen, setForbiddenSeen] = useState(false)
  const textarea = useRef<HTMLTextAreaElement>(null)
  const { remove } = list
  const { addMessages, refreshLatest, reload } = view
  const { availability, refresh: refreshCapabilities } = capabilities

  useEffect(() => {
    if (view.status === 'error' && classifyError(view.error) === 'not_found') remove(conversationId)
  }, [view.status, view.error, conversationId, remove])

  const addReply = useCallback((message: Message) => addMessages([message]), [addMessages])
  // A retry refused with assistant_disabled: replies are off now. If capabilities said otherwise,
  // the backend's configuration changed, so ask for them again (once; never polled).
  const markRepliesUnavailable = useCallback(() => {
    setRepliesUnavailable(true)
    if (availability === 'available') refreshCapabilities()
  }, [availability, refreshCapabilities])
  // A 403 on a send or reply action: the permission is gone, so what capabilities said may no longer
  // apply. Ask the backend again; its answer (403 → the notice stops saying messaging is available,
  // 200 → unchanged) decides. Nothing is hidden or decided here.
  const handleForbidden = useCallback(() => {
    setForbiddenSeen(true)
    refreshCapabilities()
  }, [refreshCapabilities])
  const turns = useTurns({
    conversationId,
    onReply: addReply,
    onRepliesUnavailable: markRepliesUnavailable,
    onGone: reload,
    onForbidden: handleForbidden,
  })
  const { track: trackTurn, load: loadTurn, restore: restoreTurn } = turns

  // Once the history is loaded (on open, reload or return), restore the latest turn's state. The
  // screen is keyed by conversation, so a different conversation gets a fresh tracker; a reload
  // passes through 'loading' and restores again. Not repeated otherwise: no polling.
  useEffect(() => {
    if (view.status === 'ready') restoreTurn()
  }, [view.status, restoreTurn])

  const handleStored = useCallback(
    (result: SendMessageResult) => {
      addMessages(storedMessages(result))
      // No turn and no reply: the assistant is switched off. Say so once; never fake a reply.
      const noReply = result.turn === null && result.assistantMessage === null
      if (noReply) setRepliesUnavailable(true)
      if (result.turn) trackTurn(result.turn)
      // The send result outranks capabilities. When they disagree, the backend's configuration
      // changed since capabilities were read: ask again so the notice and the limit follow.
      if ((noReply && availability === 'available') || (result.turn && availability === 'unavailable')) {
        refreshCapabilities()
      }
    },
    [addMessages, availability, refreshCapabilities, trackTurn],
  )

  // A resend that was already stored: show the stored copy, and its turn when it has one.
  const handleAlreadyStored = useCallback(
    async (duplicate: DuplicateRef | null) => {
      await refreshLatest()
      if (duplicate?.turnId) loadTurn(duplicate.turnId)
    },
    [loadTurn, refreshLatest],
  )

  // Refused because a reply is still being prepared: bring in the newest messages (the blocking
  // turn may answer one sent from another tab) and show that turn with its Cancel action.
  const handleTurnInProgress = useCallback(
    (turn: TurnRef | null) => {
      refreshLatest().catch(() => {})
      if (turn) loadTurn(turn.turnId)
    },
    [loadTurn, refreshLatest],
  )

  const sender = useMessageSender({
    conversationId,
    onStored: handleStored,
    onAlreadyStored: handleAlreadyStored,
    onTurnInProgress: handleTurnInProgress,
    onGone: reload,
    onForbidden: handleForbidden,
  })

  function handleSend(content: string) {
    if (sender.sending) return
    sender.send(content)
    setDraft('')
    textarea.current?.focus()
  }

  function handleEdit(clientMessageId: string) {
    const text = sender.takeBack(clientMessageId)
    if (text === null) return
    setDraft((current) => (current.trim() ? `${text}\n\n${current}` : text))
    textarea.current?.focus()
  }

  function handleDeleted(outcome: DeleteOutcome) {
    remove(conversationId)
    setConfirmingDelete(false)
    navigate('/conversations', { replace: true, state: { notice: outcome satisfies ConversationsNotice } })
  }

  if (view.status === 'loading') return <ConversationSkeleton />

  if (view.status === 'error' || !view.conversation) {
    return <ConversationErrorState error={view.error} onRetry={view.reload} backTo="/conversations" />
  }

  const conversation = view.conversation
  return (
    <div className="flex h-full flex-col">
      <ConversationHeader conversation={conversation} onDelete={() => setConfirmingDelete(true)} />
      <CapabilitiesNotice capabilities={capabilities} alreadyAnnounced={forbiddenSeen} />
      <MessageList
        messages={view.messages}
        pending={sender.pending}
        turns={turns.byMessage}
        onRetryTurn={turns.retry}
        onCancelTurn={turns.cancel}
        onRefreshTurn={turns.refresh}
        repliesUnavailable={repliesUnavailable || availability === 'unavailable'}
        repliesNoticeShown={availability === 'unavailable'}
        hasEarlier={view.hasEarlier}
        loadingEarlier={view.loadingEarlier}
        loadEarlierError={view.loadEarlierError}
        onLoadEarlier={view.loadEarlier}
        sending={sender.sending}
        onResend={sender.resend}
        onEdit={handleEdit}
      />
      <RestoreNotice state={turns.restoreState} onRetry={restoreTurn} />
      <MessageComposer
        draft={draft}
        onDraftChange={setDraft}
        onSend={handleSend}
        sending={sender.sending}
        maxChars={capabilities.maxChars}
        textareaRef={textarea}
      />
      {confirmingDelete && (
        <DeleteConversationDialog
          conversationId={conversation.id}
          title={conversationTitle(conversation)}
          onClose={() => setConfirmingDelete(false)}
          onDeleted={handleDeleted}
        />
      )}
    </div>
  )
}
