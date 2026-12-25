interface SpinnerProps {
  /** Announced to screen readers. Pass null when surrounding text already says what is loading. */
  label?: string | null
  className?: string
}

export function Spinner({ label = 'Loading', className = 'size-5' }: SpinnerProps) {
  const icon = (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={`animate-spin text-indigo-600 ${className}`}>
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25" />
      <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
    </svg>
  )
  if (label === null) return icon
  return (
    <span role="status" className="inline-flex items-center">
      {icon}
      <span className="sr-only">{label}</span>
    </span>
  )
}
