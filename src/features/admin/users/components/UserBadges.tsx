import { Badge } from '@/components/ui/Badge'
import { roleLabel } from '../../format'

export function StatusBadge({ active }: { active: boolean }) {
  return active ? <Badge tone="green">Active</Badge> : <Badge tone="neutral">Inactive</Badge>
}

export function RoleBadges({ roles }: { roles: string[] }) {
  if (roles.length === 0) return <span className="text-sm text-slate-500">No roles</span>
  return (
    <span className="flex flex-wrap gap-1">
      {roles.map((role) => (
        <Badge key={role} tone={role === 'super_admin' ? 'indigo' : 'neutral'}>
          {roleLabel(role)}
        </Badge>
      ))}
    </span>
  )
}
