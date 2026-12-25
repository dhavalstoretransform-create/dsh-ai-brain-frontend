import { Button } from '@/components/ui/Button'

interface RouteErrorPageProps {
  /** True when the layout itself failed, so the page must supply its own frame. */
  fullPage?: boolean
}

/**
 * Shown when a screen throws while rendering. It deliberately shows no error details:
 * exception text and stack traces can leak internals and mean nothing to users.
 */
export function RouteErrorPage({ fullPage = false }: RouteErrorPageProps) {
  const content = (
    <section role="alert" className="space-y-3">
      <h1 className="text-xl font-semibold text-slate-900">Something went wrong</h1>
      <p className="text-sm text-slate-600">
        This page could not be displayed. Reload to try again, or go back to the dashboard.
      </p>
      <div className="flex flex-wrap items-center gap-4">
        <Button onClick={() => window.location.reload()}>Reload page</Button>
        {/* A full navigation, not <Link>: it resets whatever state caused the failure. */}
        <a href="/" className="text-sm font-medium text-indigo-600 hover:text-indigo-500">
          Go to dashboard
        </a>
      </div>
    </section>
  )

  if (!fullPage) return content

  return (
    <div className="min-h-svh bg-slate-50 text-slate-900">
      <main id="main" className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        {content}
      </main>
    </div>
  )
}
