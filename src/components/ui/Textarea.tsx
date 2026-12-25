import { type Ref, type TextareaHTMLAttributes, useCallback, useLayoutEffect, useRef } from 'react'
import { fieldClass } from './Input'

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  ref?: Ref<HTMLTextAreaElement>
  /** Grows with its content up to this many rows, then scrolls. Default 8. */
  maxRows?: number
}

/**
 * Multi-line input that grows with its content (for the chat composer and similar).
 * It is controlled like a normal textarea; keyboard behaviour such as Enter-to-send
 * belongs to the component that uses it.
 */
export function Textarea({ className = '', maxRows = 8, rows = 1, ref, value, ...props }: TextareaProps) {
  const inner = useRef<HTMLTextAreaElement | null>(null)

  const setRefs = useCallback(
    (node: HTMLTextAreaElement | null) => {
      inner.current = node
      if (typeof ref === 'function') ref(node)
      else if (ref) ref.current = node
    },
    [ref],
  )

  useLayoutEffect(() => {
    const node = inner.current
    if (!node) return
    const style = getComputedStyle(node)
    const lineHeight = Number.parseFloat(style.lineHeight) || 20
    const chrome =
      Number.parseFloat(style.paddingTop) +
      Number.parseFloat(style.paddingBottom) +
      Number.parseFloat(style.borderTopWidth) +
      Number.parseFloat(style.borderBottomWidth)
    const max = lineHeight * maxRows + (Number.isFinite(chrome) ? chrome : 0)
    node.style.height = 'auto'
    const height = Math.min(node.scrollHeight, max)
    node.style.height = `${height}px`
    node.style.overflowY = node.scrollHeight > max ? 'auto' : 'hidden'
  }, [value, maxRows])

  return (
    <textarea ref={setRefs} rows={rows} value={value} className={`${fieldClass} resize-none ${className}`} {...props} />
  )
}
