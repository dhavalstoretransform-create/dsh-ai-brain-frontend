import axios from 'axios'
import { env } from '@/config/env'
import { toApiError } from './api-error'
import { getAccessToken } from './auth-token'

export const API_V1_PATH = '/api/v1'

/**
 * The single HTTP client for the backend API. Feature `api.ts` files use it;
 * components never import axios directly.
 */
export const apiClient = axios.create({
  baseURL: `${env.apiBaseUrl}${API_V1_PATH}`,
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
  (error: unknown) => Promise.reject(toApiError(error)),
)
