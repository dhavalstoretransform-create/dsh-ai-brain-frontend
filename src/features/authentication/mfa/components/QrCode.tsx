import { useMemo } from 'react'
import { encode } from 'uqr'

/** One SVG path with a unit square per dark module. */
function toPath(rows: boolean[][]): string {
  return rows.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ''))).join('')
}

/**
 * A QR code drawn in the browser as SVG: the value is a secret and never leaves the page. Renders
 * nothing if it cannot be encoded; the key for typing by hand is always shown next to it.
 */
export function QrCode({ value, label }: { value: string; label: string }) {
  const code = useMemo(() => {
    try {
      const { data, size } = encode(value, { ecc: 'M', border: 4 })
      return { size, path: toPath(data) }
    } catch {
      return null
    }
  }, [value])
  if (!code) return null
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${code.size} ${code.size}`}
      shapeRendering="crispEdges"
      className="mx-auto block w-full max-w-56 rounded-md bg-white ring-1 ring-slate-200"
    >
      <rect width="100%" height="100%" fill="#fff" />
      <path d={code.path} fill="#000" />
    </svg>
  )
}
