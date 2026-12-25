import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { SafeMarkdown } from './SafeMarkdown'

function renderMarkdown(text: string) {
  return render(<SafeMarkdown>{text}</SafeMarkdown>).container
}

describe('SafeMarkdown', () => {
  it('renders ordinary markdown', () => {
    const container = renderMarkdown(
      '**Bold** and _italic_\n\n- one\n- two\n\n1. first\n\n> quote\n\n`inline`\n\n```\nblock\n```',
    )

    expect(container.querySelector('strong')).toHaveTextContent('Bold')
    expect(container.querySelector('em')).toHaveTextContent('italic')
    expect(container.querySelectorAll('ul li')).toHaveLength(2)
    expect(container.querySelector('ol li')).toHaveTextContent('first')
    expect(container.querySelector('blockquote')).toHaveTextContent('quote')
    expect(container.querySelector('pre code')).toHaveTextContent('block')
  })

  it('renders safe links in a new tab without opener or referrer', () => {
    renderMarkdown('[Coaching guide](https://example.com/guide)')

    const link = screen.getByRole('link', { name: 'Coaching guide' })
    expect(link).toHaveAttribute('href', 'https://example.com/guide')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer nofollow')
  })

  it.each([
    '[click](javascript:alert(1))',
    '[click](JAVASCRIPT:alert(1))',
    '[click](&#106;avascript:alert(1))',
    '[click](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)',
    '[click](vbscript:msgbox(1))',
    '[click](/admin/delete)',
    '[click][ref]\n\n[ref]: javascript:alert(1)',
    '<javascript:alert(1)>',
  ])('turns unsafe link %j into plain text', (text) => {
    const container = renderMarkdown(text)

    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    expect(container.querySelector('[href]')).toBeNull()
  })

  it.each([
    '<script>alert(1)</script>',
    '<img src=x onerror="alert(1)">',
    '<iframe src="https://evil.example.com"></iframe>',
    '<a href="javascript:alert(1)">click</a>',
    '<div onclick="alert(1)">x</div>',
    '<style>body{display:none}</style>',
    '<svg><script>alert(1)</script></svg>',
    'Hello <b onmouseover="alert(1)">world</b>',
    '<form action="https://evil.example.com"><input name="password"></form>',
  ])('never renders raw HTML: %j', (text) => {
    const output = renderMarkdown(text).firstElementChild // the component's own wrapper

    for (const tag of ['script', 'img', 'iframe', 'a', 'style', 'svg', 'form', 'input', 'b', 'div']) {
      expect(output?.querySelector(tag)).toBeNull()
    }
    expect(output?.innerHTML).not.toMatch(/\son\w+=/i)
  })

  it('never loads images, showing only their alt text', () => {
    const container = renderMarkdown('![chart of results](https://tracker.example.com/pixel.png?data=secret)')

    expect(container.querySelector('img')).toBeNull()
    expect(container).toHaveTextContent('[chart of results]')
    expect(container.innerHTML).not.toContain('tracker.example.com')
  })

  it('caps headings at h3 and h4', () => {
    const container = renderMarkdown('# One\n\n## Two\n\n### Three\n\n###### Six')

    expect(container.querySelector('h1, h2')).toBeNull()
    expect([...container.querySelectorAll('h3, h4')].map((h) => h.tagName)).toEqual(['H3', 'H3', 'H4', 'H4'])
  })

  it('renders text that looks like markup as text', () => {
    renderMarkdown('Use `<script>` tags carefully & escape them')

    expect(screen.getByText('<script>')).toBeInTheDocument()
  })
})
