import { describe, expect, it } from 'vitest'
import { resolveApiV1Url } from './env'

const resolve = (value: string | undefined) => resolveApiV1Url('VITE_API_BASE_URL', value)

describe('VITE_API_BASE_URL', () => {
  it('turns a backend origin into its /api/v1 URL, as before', () => {
    expect(resolve('http://localhost:8000')).toBe('http://localhost:8000/api/v1')
    expect(resolve('https://api.example.com/')).toBe('https://api.example.com/api/v1')
  })

  it('maps /api to same-origin /api/v1, so the refresh cookie path (/api/v1/auth) matches', () => {
    expect(resolve('/api')).toBe('/api/v1')
    expect(resolve('/api/')).toBe('/api/v1')
  })

  it('refuses other relative values and missing values', () => {
    expect(() => resolve('/backend')).toThrow(/absolute URL or "\/api"/)
    expect(() => resolve('/api/v1')).toThrow(/absolute URL or "\/api"/)
    expect(() => resolve('api')).toThrow(/absolute URL or "\/api"/)
    // A Windows path (e.g. what Git Bash turns "/api" into) parses as a URL with scheme "c:".
    expect(() => resolve('C:/Program Files/Git/api')).toThrow(/http\(s\) URL or "\/api"/)
    expect(() => resolve('ftp://example.com')).toThrow(/http\(s\) URL or "\/api"/)
    expect(() => resolve('')).toThrow(/Missing required environment variable/)
    expect(() => resolve(undefined)).toThrow(/Missing required environment variable/)
  })
})
