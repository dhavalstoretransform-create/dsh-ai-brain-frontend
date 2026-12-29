import { type FormEvent, type KeyboardEvent, type Ref, useId } from 'react'
import { Textarea } from '@/components/ui/Textarea'
import { type DraftProblem, checkDraft } from '../draft'

const number = new Intl.NumberFormat('en')

function problemText(problem: Exclude<DraftProblem, null>, length: number, maxChars: number): string {
  if (problem === 'control_characters') return 'This message contains characters that cannot be sent.'
  const over = length - maxChars
  return `This message is ${number.format(over)} ${over === 1 ? 'character' : 'characters'} too long. The limit is ${number.format(maxChars)}.`
}

interface MessageInputProps {
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
  /** Sending is blocked (a send is in flight); typing is still allowed. */
  sendDisabled: boolean
  problem: DraftProblem
  /** The backend's message limit (capabilities), for the counter and the too-long text. */
  maxChars: number
  textareaRef?: Ref<HTMLTextAreaElement>
}

/**
 * The text field and send button. Enter sends, Shift+Enter starts a new line, and Enter while an
 * input method is composing (e.g. Japanese) is left alone. The counter appears near the limit.
 */
export function MessageInput({
  value,
  onChange,
  onSubmit,
  sendDisabled,
  problem,
  maxChars,
  textareaRef,
}: MessageInputProps) {
  const ids = { input: useId(), problem: useId(), hint: useId() }
  const length = value.trim().length
  const canSend = length > 0 && problem === null && !sendDisabled

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (canSend) onSubmit()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    if (canSend) onSubmit()
  }

  return (
    <form onSubmit={handleSubmit} className="mx-auto w-full max-w-3xl">
      <label htmlFor={ids.input} className="sr-only">
        Message
      </label>
      <div className="flex items-end gap-2 rounded-xl border border-slate-300 bg-white p-2 shadow-sm focus-within:border-indigo-500 focus-within:ring-1 focus-within:ring-indigo-500 has-[[aria-invalid=true]]:border-red-500 has-[[aria-invalid=true]]:ring-red-500">
        <Textarea
          ref={textareaRef}
          id={ids.input}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Write a message…"
          maxRows={8}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? ids.problem : ids.hint}
          className="border-0! px-2 shadow-none! focus:ring-0!"
        />
        <button
          type="submit"
          disabled={!canSend}
          aria-label="Send message"
          title="Send message"
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white hover:bg-indigo-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:bg-indigo-200"
        >
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="size-5">
            <path d="M3.1 2.3a.75.75 0 0 0-.98.97l2.28 5.95a.75.75 0 0 0 .58.47l6.27 1.04c.24.04.24.38 0 .42l-6.27 1.04a.75.75 0 0 0-.58.47l-2.28 5.95a.75.75 0 0 0 .98.97l15-7.5a.75.75 0 0 0 0-1.34l-15-7.5Z" />
          </svg>
        </button>
      </div>
      <div className="mt-1.5 flex min-h-5 items-start justify-between gap-3 px-1 text-xs">
        {problem ? (
          <p id={ids.problem} role="alert" className="text-red-600">
            {problemText(problem, length, maxChars)}
          </p>
        ) : (
          <p id={ids.hint} className="hidden text-slate-500 sm:block">
            Enter to send · Shift+Enter for a new line
          </p>
        )}
        {length > maxChars * 0.9 && (
          <p className={`shrink-0 tabular-nums ${length > maxChars ? 'text-red-600' : 'text-slate-500'}`}>
            {number.format(length)} / {number.format(maxChars)}
          </p>
        )}
      </div>
    </form>
  )
}

interface MessageComposerProps {
  draft: string
  onDraftChange: (draft: string) => void
  /** Called with the trimmed text when the user sends a valid message. */
  onSend: (content: string) => void
  sending: boolean
  /** The backend's message limit (capabilities), or the fallback while it is unknown. */
  maxChars: number
  textareaRef?: Ref<HTMLTextAreaElement>
}

/**
 * The composer: checks the draft and hands valid text to `onSend`, which clears the draft (the text
 * moves into the history as a pending message). Sending is refused while a send is in flight, so a
 * double click or a held Enter sends once.
 */
export function MessageComposer({ draft, onDraftChange, onSend, sending, maxChars, textareaRef }: MessageComposerProps) {
  const problem = checkDraft(draft, maxChars)
  return (
    <div className="shrink-0 border-t border-slate-200 bg-white px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
      <MessageInput
        value={draft}
        onChange={onDraftChange}
        onSubmit={() => onSend(draft.trim())}
        sendDisabled={sending}
        problem={problem}
        maxChars={maxChars}
        textareaRef={textareaRef}
      />
    </div>
  )
}
