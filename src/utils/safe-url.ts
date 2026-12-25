/**
 * Returns a normalised URL when `url` is an absolute http(s) link, otherwise undefined.
 * Use it for every link built from untrusted text: it rejects javascript:, data:, vbscript:,
 * relative and malformed URLs.
 */
export function safeHref(url: string): string | undefined {
  const trimmed = url.trim()
  // Require "//" so oddities such as "https:example.com" are not treated as links.
  if (!/^https?:\/\//i.test(trimmed)) return undefined
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : undefined
  } catch {
    return undefined
  }
}
