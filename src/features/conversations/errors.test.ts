import { describe, expect, it } from 'vitest'
import { ApiError, type ApiErrorDetail } from '@/services/api-error'
import {
  describeConversationError,
  describeTurnOutcome,
  isAssistantDisabled,
  isOutcomeUnknown,
  readDuplicate,
  readTurnRef,
} from './errors'

function http(status: number, code: string, details?: ApiErrorDetail[], retryAfterSeconds?: number): ApiError {
  return new ApiError({ kind: 'http', status, code, message: 'BACKEND TEXT', details, retryAfterSeconds })
}

describe('readTurnRef', () => {
  it('reads the turn a 409 names', () => {
    expect(readTurnRef(http(409, 'turn_in_progress', [{ turn_id: 't-1', status: 'processing', attempt_count: 1 }]))).toEqual(
      { turnId: 't-1', status: 'processing', attemptCount: 1 },
    )
  })

  it('is null without details (database uniqueness path), for other statuses, or bad values', () => {
    expect(readTurnRef(http(409, 'turn_in_progress'))).toBeNull()
    expect(readTurnRef(http(404, 'not_found', [{ turn_id: 't', status: 'failed', attempt_count: 1 }]))).toBeNull()
    expect(readTurnRef(http(409, 'x', [{ turn_id: 't', status: 'exploded', attempt_count: 1 }]))).toBeNull()
    expect(readTurnRef(http(409, 'x', [{ turn_id: 't', status: 'failed', attempt_count: '1' }]))).toBeNull()
    expect(readTurnRef(new Error('x'))).toBeNull()
  })
})

describe('readDuplicate', () => {
  const detail = {
    field: 'client_message_id',
    message: 'already stored',
    message_id: 'm-1',
    assistant_message_id: 'm-2',
    turn_id: 't-1',
    turn_status: 'completed',
  }

  it('reads what was already stored', () => {
    expect(readDuplicate(http(409, 'duplicate_message', [detail]))).toEqual({
      messageId: 'm-1',
      assistantMessageId: 'm-2',
      turnId: 't-1',
      turnStatus: 'completed',
    })
  })

  it('accepts a message stored without a turn (assistant disabled)', () => {
    expect(
      readDuplicate(
        http(409, 'duplicate_message', [{ ...detail, assistant_message_id: null, turn_id: null, turn_status: null }]),
      ),
    ).toEqual({ messageId: 'm-1', assistantMessageId: null, turnId: null, turnStatus: null })
  })

  it('is null for other codes or an unexpected body', () => {
    expect(readDuplicate(http(409, 'turn_in_progress', [detail]))).toBeNull()
    expect(readDuplicate(http(409, 'duplicate_message', [{ message_id: 'm-1' }]))).toBeNull()
    expect(readDuplicate(http(409, 'duplicate_message'))).toBeNull()
  })
})

describe('outcome helpers', () => {
  it('treats network failures and timeouts as unknown outcomes, not failures', () => {
    expect(isOutcomeUnknown(new ApiError({ kind: 'network', code: 'network_error', message: 'x' }))).toBe(true)
    expect(isOutcomeUnknown(new ApiError({ kind: 'timeout', code: 'timeout', message: 'x' }))).toBe(true)
    expect(isOutcomeUnknown(http(500, 'internal_error'))).toBe(false)
    expect(isOutcomeUnknown(http(409, 'duplicate_message'))).toBe(false)
  })

  it('recognises assistant_disabled', () => {
    expect(isAssistantDisabled(http(409, 'assistant_disabled'))).toBe(true)
    expect(isAssistantDisabled(http(409, 'turn_not_retryable'))).toBe(false)
  })
})

describe('describeConversationError', () => {
  it('never shows the backend message', () => {
    const codes = [
      'not_found',
      'permission_denied',
      'duplicate_message',
      'turn_in_progress',
      'turn_state_changed',
      'turn_not_retryable',
      'turn_attempts_exhausted',
      'turn_not_latest',
      'assistant_disabled',
      'conflict',
      'internal_error',
      'something_new',
    ]
    for (const code of codes) {
      expect(describeConversationError(http(409, code))).not.toContain('BACKEND TEXT')
    }
  })

  it('treats a 404 and an invalid id the same way, without saying whose it is', () => {
    const notFound = describeConversationError(http(404, 'not_found'))
    expect(describeConversationError(new ApiError({ kind: 'unknown', code: 'invalid_id', message: 'x' }))).toBe(notFound)
    expect(notFound).toMatch(/not found/i)
  })

  it('names the wait for a 429 when known, and falls back to a minute', () => {
    expect(describeConversationError(http(429, 'rate_limited', undefined, 12))).toContain('12 seconds')
    expect(describeConversationError(http(429, 'rate_limited', undefined, 1))).toContain('1 second ')
    expect(describeConversationError(http(429, 'rate_limited'))).toContain('a minute')
  })

  it('explains a refused message without echoing details', () => {
    expect(
      describeConversationError(http(422, 'validation_error', [{ field: 'body.content', message: 'BACKEND TEXT' }])),
    ).toMatch(/cannot be sent/)
    expect(describeConversationError(http(422, 'validation_error', [{ field: 'body.title', message: 'x' }]))).toMatch(
      /not valid/,
    )
  })

  it('uses the client-written network text and a generic 5xx text', () => {
    expect(
      describeConversationError(new ApiError({ kind: 'network', code: 'network_error', message: 'Cannot reach the server.' })),
    ).toBe('Cannot reach the server.')
    expect(describeConversationError(http(503, 'service_unavailable'))).toMatch(/temporarily unavailable/)
    expect(describeConversationError(new Error('boom'))).toBe('Something went wrong. Please try again.')
  })
})

describe('describeTurnOutcome', () => {
  it('says nothing for turns that are completed or still running', () => {
    expect(describeTurnOutcome({ status: 'completed', errorCode: null })).toBeNull()
    expect(describeTurnOutcome({ status: 'processing', errorCode: null })).toBeNull()
    expect(describeTurnOutcome({ status: 'pending', errorCode: null })).toBeNull()
  })

  it('explains cancelled and failed turns in frontend words', () => {
    expect(describeTurnOutcome({ status: 'cancelled', errorCode: null })).toBe('The reply was cancelled.')
    expect(describeTurnOutcome({ status: 'failed', errorCode: 'provider_timeout' })).toMatch(/too long/)
    expect(describeTurnOutcome({ status: 'failed', errorCode: 'conversation_advanced' })).toMatch(/newer message/)
    expect(describeTurnOutcome({ status: 'failed', errorCode: 'processing_error' })).toBe('The reply could not be prepared.')
    expect(describeTurnOutcome({ status: 'failed', errorCode: 'brand_new_code' })).toBe('The reply could not be prepared.')
  })
})
