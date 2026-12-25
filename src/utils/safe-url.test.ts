import { describe, expect, it } from 'vitest'
import { safeHref } from './safe-url'

describe('safeHref', () => {
  it('accepts absolute http and https URLs', () => {
    expect(safeHref('https://example.com/a?b=1')).toBe('https://example.com/a?b=1')
    expect(safeHref('HTTP://Example.com')).toBe('http://example.com/')
  })

  it.each([
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    ' javascript:alert(1)',
    'java\tscript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    'mailto:someone@example.com',
    '/relative/path',
    '//evil.example.com',
    'https:evil.example.com',
    'https://',
    '',
  ])('rejects %j', (url) => {
    expect(safeHref(url)).toBeUndefined()
  })
})
