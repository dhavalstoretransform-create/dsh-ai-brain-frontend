import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { IconButton } from '@/components/ui/IconButton'

interface SidebarLayoutProps {
  /** Names the sidebar landmark and the buttons that open and close it, e.g. "Conversations". */
  sidebarLabel: string
  sidebar: ReactNode
  children: ReactNode
  /**
   * The drawer closes whenever this value changes. Pass the current path so choosing a link in the
   * drawer (e.g. opening a conversation) also closes it.
   */
  closeKey?: string
}

/**
 * Two-pane layout for full-height screens such as chat: a sidebar beside the content on large
 * screens, and a drawer on small ones. It fills its parent's height (use it inside a parent with a
 * definite height, e.g. `h-dvh` minus the header) and leaves scrolling to each pane.
 *
 * While the drawer is open the content is inert, so focus cannot leave the drawer; Escape or the
 * backdrop closes it and focus returns to the button that opened it.
 */
export function SidebarLayout({ sidebarLabel, sidebar, children, closeKey }: SidebarLayoutProps) {
  const [open, setOpen] = useState(false)
  const drawerId = useId()
  const openButton = useRef<HTMLButtonElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(false)
  const [lastCloseKey, setLastCloseKey] = useState(closeKey)

  // Adjusting state while rendering (React's pattern for reacting to a prop change).
  if (lastCloseKey !== closeKey) {
    setLastCloseKey(closeKey)
    setOpen(false)
  }

  useEffect(() => {
    if (open) closeButton.current?.focus()
    else if (wasOpen.current) openButton.current?.focus()
    wasOpen.current = open
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    // Close the drawer if the window grows past the breakpoint, where it no longer applies.
    const wide = window.matchMedia?.('(min-width: 64rem)')
    const onWide = (event: MediaQueryListEvent) => {
      if (event.matches) setOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    wide?.addEventListener('change', onWide)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      wide?.removeEventListener('change', onWide)
    }
  }, [open])

  return (
    <div className="relative flex h-full min-h-0">
      {/* Large screens: always-visible column. */}
      <aside aria-label={sidebarLabel} className="hidden w-72 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
        {sidebar}
      </aside>

      {/* Small screens: drawer. */}
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div aria-hidden="true" data-testid="sidebar-backdrop" className="absolute inset-0 bg-slate-900/40" onClick={() => setOpen(false)} />
          <aside
            id={drawerId}
            aria-label={sidebarLabel}
            aria-modal="true"
            role="dialog"
            className="absolute inset-y-0 left-0 flex w-[min(20rem,85vw)] flex-col bg-white shadow-xl"
          >
            <div className="flex justify-end border-b border-slate-200 p-2">
              <IconButton ref={closeButton} label={`Close ${sidebarLabel.toLowerCase()}`} onClick={() => setOpen(false)}>
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="size-5">
                  <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
                </svg>
              </IconButton>
            </div>
            <div className="flex min-h-0 flex-1 flex-col">{sidebar}</div>
          </aside>
        </div>
      )}

      <div inert={open} className="flex min-w-0 flex-1 flex-col">
        <div className="border-b border-slate-200 p-2 lg:hidden">
          <IconButton
            ref={openButton}
            label={`Open ${sidebarLabel.toLowerCase()}`}
            aria-expanded={open}
            aria-controls={open ? drawerId : undefined}
            onClick={() => setOpen(true)}
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="size-5">
              <path d="M2 4.75A.75.75 0 0 1 2.75 4h14.5a.75.75 0 0 1 0 1.5H2.75A.75.75 0 0 1 2 4.75Zm0 5.25a.75.75 0 0 1 .75-.75h14.5a.75.75 0 0 1 0 1.5H2.75A.75.75 0 0 1 2 10Zm0 5.25a.75.75 0 0 1 .75-.75h14.5a.75.75 0 0 1 0 1.5H2.75a.75.75 0 0 1-.75-.75Z" />
            </svg>
          </IconButton>
        </div>
        <div className="min-h-0 flex-1">{children}</div>
      </div>
    </div>
  )
}
