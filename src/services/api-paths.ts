import { env } from '@/config/env'

export const API_V1_PATH = '/api/v1'
/** Absolute (`http://localhost:8000/api/v1`) in development, same-origin (`/api/v1`) behind the Vercel proxy. */
export const API_V1_URL = env.apiV1Url
