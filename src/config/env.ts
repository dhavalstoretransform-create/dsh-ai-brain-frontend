/**
 * The only module that reads `import.meta.env`. Everything else imports `env`.
 * Values are validated once at startup so a misconfigured build fails loudly.
 */

function readUrl(name: keyof ImportMetaEnv): string {
  const value = import.meta.env[name]
  if (!value) {
    throw new Error(`Missing required environment variable ${name}. See .env.example.`)
  }
  try {
    return new URL(value).toString().replace(/\/+$/, '')
  } catch {
    throw new Error(`Environment variable ${name} must be an absolute URL, got "${value}".`)
  }
}

export const env = {
  apiBaseUrl: readUrl('VITE_API_BASE_URL'),
} as const
