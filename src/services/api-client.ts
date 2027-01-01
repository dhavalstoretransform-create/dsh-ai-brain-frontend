import axios, { type InternalAxiosRequestConfig, isAxiosError } from 'axios'
import { toApiError } from './api-error'
import { API_V1_URL } from './api-paths'
import { endSessionNeedingMfa, refreshSession } from './auth-session'
import { getAccessToken } from './auth-token'

export { API_V1_PATH } from './api-paths'

interface RetriableConfig extends InternalAxiosRequestConfig {
  _authRetried?: boolean
}

/**
 * The single HTTP client for the backend API. Feature `api.ts` files use it;
 * components never import axios directly.
 *
 * On a 401 it refreshes the session once (shared with any other request doing the same)
 * and retries the request once. A 401 means the server rejected the request before running
 * it, so retrying is safe even for POST/PATCH.
 *
 * On a 403 `mfa_required` the session itself is not usable: it is ended here, for every screen, and
 * the user signs in again with their second factor. Nothing is retried.
 */
export const apiClient = axios.create({
  baseURL: API_V1_URL,
  timeout: 15_000,
  headers: { Accept: 'application/json' },
})

apiClient.interceptors.request.use((config) => {
  const token = getAccessToken()
  if (token) {
    config.headers.set('Authorization', `Bearer ${token}`)
  }
  return config
})

// Every failure leaves the client as an ApiError, so callers handle one shape.
apiClient.interceptors.response.use(
  (response) => response,
  async (error: unknown) => {
    const apiError = toApiError(error)
    const config = isAxiosError(error) ? (error.config as RetriableConfig | undefined) : undefined
    if (apiError.status === 403 && apiError.code === 'mfa_required') {
      const sent = config?.headers.get('Authorization')
      endSessionNeedingMfa(typeof sent === 'string' ? sent.replace(/^Bearer /, '') : null)
    }
    if (apiError.status !== 401 || !config || config._authRetried) {
      throw apiError
    }
    config._authRetried = true

    // If another request already refreshed while this one was in flight, just retry.
    const sentWith = config.headers.get('Authorization')
    const current = getAccessToken()
    if (!current || sentWith === `Bearer ${current}`) {
      try {
        await refreshSession()
      } catch {
        throw apiError // the session is over: AuthProvider has been told and redirects
      }
    }
    return apiClient(config)
  },
)
