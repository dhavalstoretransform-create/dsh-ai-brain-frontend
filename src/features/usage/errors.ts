import { ApiError } from '@/services/api-error'

/** Frontend wording for a failed usage report request. Backend text is never shown. */
export function describeUsageError(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Something went wrong. Please try again.'
  if (error.kind === 'network' || error.kind === 'timeout') return error.message
  if (error.status === 401) return 'Your session has ended. Please sign in again.'
  if (error.status === 403) return "You don't have access to these usage reports."
  if (error.status === 404) return 'This user was not found.'
  if (error.status === 422) return 'Choose a valid date range of at most a year.'
  if (error.status === 429) return 'Too many requests. Please wait a moment and try again.'
  if (error.status !== undefined && error.status >= 500) {
    return 'Usage reports are temporarily unavailable. Please try again.'
  }
  return 'Something went wrong. Please try again.'
}
