import { useCallback, useEffect, useRef, useState } from 'react'
import { type ApiError, toApiError } from '@/services/api-error'

export type ResourceState<T> =
  | { status: 'loading'; data: T | null }
  | { status: 'ready'; data: T }
  | { status: 'error'; error: ApiError; data: T | null }

type Outcome<T> = { request: string } & ({ ok: true; data: T } | { ok: false; error: ApiError })

/**
 * Loads data and reloads it whenever `key` changes (for example the date range), cancelling the
 * previous request. The last data stays visible while the next loads. Nothing is cached or logged.
 */
export function useResource<T>(load: (signal: AbortSignal) => Promise<T>, key: string) {
  const [attempt, setAttempt] = useState(0)
  const [outcome, setOutcome] = useState<Outcome<T> | null>(null)
  const [data, setData] = useState<T | null>(null)
  const loadRef = useRef(load)
  const request = `${key}#${attempt}`

  useEffect(() => {
    loadRef.current = load
  })

  useEffect(() => {
    const controller = new AbortController()
    loadRef
      .current(controller.signal)
      .then((value) => {
        if (controller.signal.aborted) return
        setData(value)
        setOutcome({ request, ok: true, data: value })
      })
      .catch((error: unknown) => {
        const apiError = toApiError(error)
        if (apiError.kind === 'cancelled' || controller.signal.aborted) return
        setOutcome({ request, ok: false, error: apiError })
      })
    return () => controller.abort()
  }, [request])

  const reload = useCallback(() => setAttempt((n) => n + 1), [])

  let state: ResourceState<T>
  if (outcome === null || outcome.request !== request) state = { status: 'loading', data }
  else if (outcome.ok) state = { status: 'ready', data: outcome.data }
  else state = { status: 'error', error: outcome.error, data }
  return { state, reload }
}
