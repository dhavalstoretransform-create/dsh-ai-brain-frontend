import { type ReactNode, useEffect, useRef } from 'react'

/** A step's title. It takes focus when the step appears, so screen readers announce where they are. */
export function StepHeading({ level, children }: { level: 1 | 2; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  const Tag = level === 1 ? 'h1' : 'h2'
  const size = level === 1 ? 'text-xl' : 'text-base'
  return (
    <Tag ref={heading} tabIndex={-1} className={`${size} font-semibold text-slate-900 focus:outline-none`}>
      {children}
    </Tag>
  )
}
