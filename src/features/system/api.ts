import { apiClient } from '@/services/api-client'
import type { HealthResponse } from './types'

export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const { data } = await apiClient.get<HealthResponse>('/health', { signal })
  return data
}
