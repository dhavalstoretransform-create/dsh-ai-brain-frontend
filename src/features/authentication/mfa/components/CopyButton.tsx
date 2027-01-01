import { useState } from 'react'
import { Button } from '@/components/ui/Button'

/** Copies text to the clipboard and says whether it worked. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [result, setResult] = useState<'copied' | 'failed' | null>(null)

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setResult('copied')
    } catch {
      setResult('failed') // not allowed, or not a secure page
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button variant="secondary" onClick={copy}>
        {label}
      </Button>
      <span role="status" className="text-sm text-slate-600">
        {result === 'copied' && 'Copied.'}
        {result === 'failed' && 'Could not copy. Select the text instead.'}
      </span>
    </span>
  )
}
