import { useCallback, useEffect, useState } from 'react'
import { type ApiError, toApiError } from '@/services/api-error'
import { fetchHealth } from '../api'
import type { HealthResponse } from '../types'

export type BackendHealthState =
  | { status: 'checking' }
  | { status: 'online'; data: HealthResponse }
  | { status: 'offline'; error: ApiError }

export function useBackendHealth() {
  const [state, setState] = useState<BackendHealthState>({ status: 'checking' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    fetchHealth(controller.signal)
      .then((data) => setState({ status: 'online', data }))
      .catch((error: unknown) => {
        const apiError = toApiError(error)
        if (apiError.kind !== 'cancelled') setState({ status: 'offline', error: apiError })
      })
    return () => controller.abort()
  }, [attempt])

  const retry = useCallback(() => {
    setState({ status: 'checking' })
    setAttempt((n) => n + 1)
  }, [])

  return { state, retry }
}
