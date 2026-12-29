import { useRef, useState } from 'react'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { deleteConversation } from '../api'
import { classifyError, describeConversationError } from '../errors'

export type DeleteOutcome = 'deleted' | 'already_deleted'

interface DeleteConversationDialogProps {
  conversationId: string
  title: string
  onClose: () => void
  /** Called once the conversation is gone: deleted now, or found already gone (404). */
  onDeleted: (outcome: DeleteOutcome) => void
}

/**
 * Confirms and performs a permanent delete. One request at a time: the buttons are disabled and
 * Escape is ignored while it runs. A 404 means the conversation is already gone (deleted
 * elsewhere, expired, or never visible to this user), so it is treated as done, not as a failure.
 */
export function DeleteConversationDialog({ conversationId, title, onClose, onDeleted }: DeleteConversationDialogProps) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)

  async function handleConfirm() {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError(null)
    try {
      await deleteConversation(conversationId)
      onDeleted('deleted')
    } catch (failure) {
      if (classifyError(failure) === 'not_found') {
        onDeleted('already_deleted')
      } else {
        setError(`The conversation could not be deleted. ${describeConversationError(failure)}`)
        setBusy(false)
      }
    } finally {
      inFlight.current = false
    }
  }

  return (
    <ConfirmDialog
      title="Delete this conversation?"
      confirmLabel="Delete"
      busyLabel="Deleting…"
      tone="danger"
      busy={busy}
      error={error}
      onConfirm={handleConfirm}
      onCancel={onClose}
    >
      <p>
        “<span className="font-medium text-slate-900">{title}</span>” and all its messages will be deleted
        permanently. This cannot be undone.
      </p>
    </ConfirmDialog>
  )
}
