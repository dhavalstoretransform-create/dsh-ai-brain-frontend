import { Link } from 'react-router-dom'

export function NotFoundPage() {
  return (
    <section className="space-y-2">
      <h1 className="text-xl font-semibold text-slate-900">Page not found</h1>
      <Link to="/" className="text-sm font-medium text-indigo-600 hover:text-indigo-500">
        Go to dashboard
      </Link>
    </section>
  )
}
