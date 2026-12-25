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
    return httpErrorFromBody(error.response.status, error.response.data)
  }

  return new ApiError({ kind: 'unknown', code: 'unknown', message: 'An unexpected error occurred.' })
}

/** Builds the ApiError for an HTTP error response from its status and (possibly non-standard) body. */
export function httpErrorFromBody(status: number, data: unknown): ApiError {
  const body = isRecord(data) && isRecord(data.error) ? (data as BackendErrorBody).error : undefined
  return new ApiError({
    kind: 'http',
    status,
    code: typeof body?.code === 'string' ? body.code : 'http_error',
    message: typeof body?.message === 'string' ? body.message : 'The request failed.',
    requestId: typeof body?.request_id === 'string' ? body.request_id : undefined,
    details: Array.isArray(body?.details) ? body.details : undefined,
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
