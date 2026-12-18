import { BackendStatus } from '@/features/system/components/BackendStatus'

export function DashboardPage() {
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">DSH AI Brain</h1>
        <p className="mt-1 text-sm text-slate-600">Attachment OS</p>
      </header>
      <BackendStatus />
    </div>
  )
}
