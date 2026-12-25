import Markdown, { type Components, type UrlTransform } from 'react-markdown'
import { safeHref } from '@/utils/safe-url'

/**
 * Renders untrusted markdown (assistant replies, knowledge excerpts) safely.
 *
 * - Raw HTML in the text is dropped, never rendered (no rehype-raw).
 * - Only a fixed set of elements is rendered; anything else is replaced by its text.
 * - Links work only for absolute http(s) URLs and open in a new tab without an opener or referrer.
 *   Any other scheme (javascript:, data:, vbscript:, relative paths) becomes plain text.
 * - Images are never loaded, because an image URL in generated text can leak data to a third
 *   party as soon as it renders. Only the alt text is shown.
 * - Headings are capped at h3/h4 so a reply cannot disturb the page's heading outline.
 *
 * Never use dangerouslySetInnerHTML for this content; the linter forbids it.
 */

const ALLOWED_ELEMENTS = [
  'p', 'br', 'strong', 'em', 'a', 'ul', 'ol', 'li', 'blockquote',
  'code', 'pre', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'img',
]

const urlTransform: UrlTransform = (url, key) => (key === 'href' ? safeHref(url) : undefined)

const headingClass = 'mt-4 mb-2 font-semibold text-slate-900 first:mt-0'

const components: Components = {
  p: ({ node: _node, ...props }) => <p className="my-2 first:mt-0 last:mb-0" {...props} />,
  a: ({ node: _node, href, children }) =>
    href ? (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="font-medium text-indigo-600 underline underline-offset-2 hover:text-indigo-500"
      >
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
  img: ({ alt }) => (alt ? <span className="text-slate-500">[{alt}]</span> : null),
  ul: ({ node: _node, ...props }) => <ul className="my-2 list-disc space-y-1 pl-6" {...props} />,
  ol: ({ node: _node, ...props }) => <ol className="my-2 list-decimal space-y-1 pl-6" {...props} />,
  blockquote: ({ node: _node, ...props }) => (
    <blockquote className="my-2 border-l-4 border-slate-200 pl-4 text-slate-600" {...props} />
  ),
  pre: ({ node: _node, ...props }) => (
    <pre className="my-2 overflow-x-auto rounded-md bg-slate-900 p-3 text-sm text-slate-100" {...props} />
  ),
  code: ({ node: _node, className, ...props }) => (
    <code className={className ?? 'rounded bg-slate-100 px-1 py-0.5 text-[0.9em] in-[pre]:bg-transparent in-[pre]:p-0'} {...props} />
  ),
  hr: () => <hr className="my-4 border-slate-200" />,
  h1: ({ children }) => <h3 className={`${headingClass} text-lg`}>{children}</h3>,
  h2: ({ children }) => <h3 className={`${headingClass} text-base`}>{children}</h3>,
  h3: ({ children }) => <h4 className={`${headingClass} text-base`}>{children}</h4>,
  h4: ({ children }) => <h4 className={headingClass}>{children}</h4>,
  h5: ({ children }) => <h4 className={headingClass}>{children}</h4>,
  h6: ({ children }) => <h4 className={headingClass}>{children}</h4>,
}

interface SafeMarkdownProps {
  children: string
  className?: string
}

export function SafeMarkdown({ children, className = '' }: SafeMarkdownProps) {
  return (
    <div className={`text-sm leading-relaxed text-slate-800 wrap-break-word ${className}`}>
      <Markdown
        skipHtml
        allowedElements={ALLOWED_ELEMENTS}
        unwrapDisallowed
        urlTransform={urlTransform}
        components={components}
      >
        {children}
      </Markdown>
    </div>
  )
}
