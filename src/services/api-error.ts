import { isAxiosError, isCancel } from 'axios'

export type ApiErrorKind = 'network' | 'timeout' | 'http' | 'cancelled' | 'unknown'

/** Shape of every backend error body: `{ error: { code, message, request_id, details } }`. */
interface BackendErrorBody {
  error?: {
    code?: string
    message?: string
    request_id?: string | null
    details?: { field: string; message: string }[]
  }
}

/** The single error type UI code deals with. Never exposes raw Axios internals. */
export class ApiError extends Error {
  readonly kind: ApiErrorKind
  readonly status: number | undefined
  readonly code: string
  readonly requestId: string | undefined
  readonly details: { field: string; message: string }[]

  constructor(options: {
    kind: ApiErrorKind
    message: string
    code: string
    status?: number
    requestId?: string
    details?: { field: string; message: string }[]
  }) {
    super(options.message)
    this.name = 'ApiError'
    this.kind = options.kind
    this.code = options.code
    this.status = options.status
    this.requestId = options.requestId
    this.details = options.details ?? []
  }
}

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error

  if (isCancel(error)) {
    return new ApiError({ kind: 'cancelled', code: 'cancelled', message: 'The request was cancelled.' })
  }

  if (isAxiosError<BackendErrorBody>(error)) {
    if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
      return new ApiError({ kind: 'timeout', code: 'timeout', message: 'The server took too long to respond.' })
    }
    if (!error.response) {
      return new ApiError({
        kind: 'network',
        code: 'network_error',
        message: 'Cannot reach the server. Check your connection or try again shortly.',
      })
    }
    const body = error.response.data?.error
    return new ApiError({
      kind: 'http',
      status: error.response.status,
      code: body?.code ?? 'http_error',
      message: body?.message ?? 'The request failed.',
      requestId: body?.request_id ?? undefined,
      details: body?.details,
    })
  }

  return new ApiError({ kind: 'unknown', code: 'unknown', message: 'An unexpected error occurred.' })
}
