import { isAxiosError, isCancel } from 'axios'

export type ApiErrorKind = 'network' | 'timeout' | 'http' | 'cancelled' | 'unknown'

/**
 * One entry of a backend error's `details`. Validation errors carry `{ field, message }`; other
 * errors carry their own keys (a conversation 409 names `turn_id`, `status`, `attempt_count`), so
 * entries are untyped here and read through a feature's own checked readers.
 */
export type ApiErrorDetail = Readonly<Record<string, unknown>>

/** Shape of every backend error body: `{ error: { code, message, request_id, details } }`. */
interface BackendErrorBody {
  error?: {
    code?: string
    message?: string
    request_id?: string | null
    details?: unknown
  }
}

/** Response headers, from Axios (`AxiosHeaders` or a plain object) or fetch (`Headers`). */
type HeaderSource = Headers | { get?: unknown } | Record<string, unknown> | undefined

/** The single error type UI code deals with. Never exposes raw Axios internals. */
export class ApiError extends Error {
  readonly kind: ApiErrorKind
  readonly status: number | undefined
  readonly code: string
  readonly requestId: string | undefined
  readonly details: readonly ApiErrorDetail[]
  /**
   * Seconds to wait before trying again, from a 429's `Retry-After` header. Undefined when absent
   * or when the browser may not read the header (a cross-origin API must list it in CORS
   * `expose_headers`).
   */
  readonly retryAfterSeconds: number | undefined

  constructor(options: {
    kind: ApiErrorKind
    message: string
    code: string
    status?: number
    requestId?: string
    details?: readonly ApiErrorDetail[]
    retryAfterSeconds?: number
  }) {
    super(options.message)
    this.name = 'ApiError'
    this.kind = options.kind
    this.code = options.code
    this.status = options.status
    this.requestId = options.requestId
    this.details = options.details ?? []
    this.retryAfterSeconds = options.retryAfterSeconds
  }

  /** The `{ field, message }` entries of a validation error, for showing next to form fields. */
  get fieldErrors(): { field: string; message: string }[] {
    return this.details.flatMap((detail) =>
      typeof detail.field === 'string' && typeof detail.message === 'string'
        ? [{ field: detail.field, message: detail.message }]
        : [],
    )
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
    return httpErrorFromBody(error.response.status, error.response.data, error.response.headers as HeaderSource)
  }

  return new ApiError({ kind: 'unknown', code: 'unknown', message: 'An unexpected error occurred.' })
}

/** Builds the ApiError for an HTTP error response from its status, (possibly non-standard) body and headers. */
export function httpErrorFromBody(status: number, data: unknown, headers?: HeaderSource): ApiError {
  const body = isRecord(data) && isRecord(data.error) ? (data as BackendErrorBody).error : undefined
  return new ApiError({
    kind: 'http',
    status,
    code: typeof body?.code === 'string' ? body.code : 'http_error',
    message: typeof body?.message === 'string' ? body.message : 'The request failed.',
    requestId: typeof body?.request_id === 'string' ? body.request_id : undefined,
    details: Array.isArray(body?.details) ? body.details.filter(isRecord) : undefined,
    retryAfterSeconds: parseRetryAfter(readHeader(headers, 'retry-after')),
  })
}

function readHeader(headers: HeaderSource, name: string): string | undefined {
  if (!headers) return undefined
  if (typeof headers.get === 'function') {
    const value: unknown = (headers.get as (key: string) => unknown).call(headers, name)
    return typeof value === 'string' ? value : value == null ? undefined : String(value)
  }
  const record = headers as Record<string, unknown>
  const key = Object.keys(record).find((candidate) => candidate.toLowerCase() === name)
  const value = key === undefined ? undefined : record[key]
  return typeof value === 'string' ? value : undefined
}

/** `Retry-After` is either whole seconds or an HTTP date; anything else is ignored. */
export function parseRetryAfter(value: string | undefined, now: number = Date.now()): number | undefined {
  if (!value) return undefined
  const trimmed = value.trim()
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed)
    return Number.isSafeInteger(seconds) ? Math.max(1, seconds) : undefined
  }
  // An HTTP date always names its weekday and month; Date.parse alone would accept "-5" as a year.
  if (!/^[a-z]{3}, \d{1,2} [a-z]{3} \d{4} \d{2}:\d{2}:\d{2} gmt$/i.test(trimmed)) return undefined
  const date = Date.parse(trimmed)
  if (Number.isNaN(date)) return undefined
  return Math.max(1, Math.ceil((date - now) / 1000))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
