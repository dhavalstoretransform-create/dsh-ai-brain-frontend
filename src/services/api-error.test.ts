import { AxiosError, AxiosHeaders, CanceledError, type AxiosResponse } from 'axios'
import { describe, expect, it } from 'vitest'
import { ApiError, httpErrorFromBody, parseRetryAfter, toApiError } from './api-error'

function httpError(status: number, data: unknown): AxiosError {
  const response = { status, data, headers: {}, config: { headers: new AxiosHeaders() }, statusText: '' }
  return new AxiosError('Request failed', 'ERR_BAD_RESPONSE', undefined, undefined, response as AxiosResponse)
}

describe('toApiError', () => {
  it('maps the backend error envelope', () => {
    const error = toApiError(
      httpError(404, { error: { code: 'not_found', message: 'Nope', request_id: 'req-123' } }),
    )

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ kind: 'http', status: 404, code: 'not_found', message: 'Nope', requestId: 'req-123' })
  })

  it('falls back to a generic message when the body is not the standard shape', () => {
    expect(toApiError(httpError(502, '<html>Bad gateway</html>'))).toMatchObject({
      kind: 'http',
      status: 502,
      code: 'http_error',
      message: 'The request failed.',
    })
  })

  it('classifies errors without a response as network errors', () => {
    expect(toApiError(new AxiosError('Network Error', 'ERR_NETWORK')).kind).toBe('network')
  })

  it('classifies timeouts and cancellations', () => {
    expect(toApiError(new AxiosError('timeout', 'ECONNABORTED')).kind).toBe('timeout')
    expect(toApiError(new CanceledError()).kind).toBe('cancelled')
  })

  it('never leaks unknown error messages', () => {
    expect(toApiError(new Error('db password is hunter2')).message).toBe('An unexpected error occurred.')
  })
})

function httpErrorWithHeaders(status: number, data: unknown, headers: Record<string, string>): AxiosError {
  const response = { status, data, headers, config: { headers: new AxiosHeaders() }, statusText: '' }
  return new AxiosError('Request failed', 'ERR_BAD_RESPONSE', undefined, undefined, response as AxiosResponse)
}

describe('error details', () => {
  it('keeps details with keys other than field and message', () => {
    const error = toApiError(
      httpError(409, {
        error: {
          code: 'turn_in_progress',
          message: 'x',
          details: [{ turn_id: 't-1', status: 'processing', attempt_count: 1 }],
        },
      }),
    )

    expect(error.details).toEqual([{ turn_id: 't-1', status: 'processing', attempt_count: 1 }])
    expect(error.fieldErrors).toEqual([])
  })

  it('exposes validation entries as field errors and drops entries that are not objects', () => {
    const error = toApiError(
      httpError(422, {
        error: { code: 'validation_error', message: 'x', details: [{ field: 'body.content', message: 'too long' }, 'junk', null] },
      }),
    )

    expect(error.details).toHaveLength(1)
    expect(error.fieldErrors).toEqual([{ field: 'body.content', message: 'too long' }])
  })

  it('ignores details that are not a list', () => {
    expect(toApiError(httpError(409, { error: { code: 'conflict', details: { turn_id: 'x' } } })).details).toEqual([])
  })
})

describe('Retry-After', () => {
  it('reads whole seconds from the header', () => {
    const error = toApiError(httpErrorWithHeaders(429, { error: { code: 'rate_limited' } }, { 'retry-after': '17' }))
    expect(error.retryAfterSeconds).toBe(17)
  })

  it('is undefined when the header is absent or hidden by CORS', () => {
    expect(toApiError(httpError(429, { error: { code: 'rate_limited' } })).retryAfterSeconds).toBeUndefined()
  })

  it('reads the header from fetch Headers too', () => {
    const error = httpErrorFromBody(429, {}, new Headers({ 'Retry-After': '3' }))
    expect(error.retryAfterSeconds).toBe(3)
  })

  it('accepts an HTTP date and ignores garbage', () => {
    const now = Date.parse('2026-12-28T10:00:00Z')
    expect(parseRetryAfter('Mon, 28 Dec 2026 10:00:30 GMT', now)).toBe(30)
    expect(parseRetryAfter('Mon, 28 Dec 2026 09:00:00 GMT', now)).toBe(1)
    expect(parseRetryAfter('soon', now)).toBeUndefined()
    expect(parseRetryAfter('-5', now)).toBeUndefined()
    expect(parseRetryAfter('0', now)).toBe(1)
    expect(parseRetryAfter(undefined, now)).toBeUndefined()
  })
})
