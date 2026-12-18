import { AxiosError, AxiosHeaders, CanceledError, type AxiosResponse } from 'axios'
import { describe, expect, it } from 'vitest'
import { ApiError, toApiError } from './api-error'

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
