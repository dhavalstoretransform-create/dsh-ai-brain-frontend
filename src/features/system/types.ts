/** Mirrors the backend `HealthResponse` schema (GET /api/v1/health). */
export interface HealthResponse {
  status: 'healthy'
  application: string
  version: string
}
