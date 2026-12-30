import { Checkbox } from '@/components/ui/Checkbox'
import { canGrantRole } from '../../access'
import { roleLabel } from '../../format'
import type { Role } from '../../types'

interface RolePickerProps {
  roles: Role[]
  selected: readonly string[]
  onChange: (selected: string[]) => void
  /** The signed-in user's permissions: roles granting more than these are shown but cannot be chosen. */
  actorPermissions: readonly string[]
  disabled?: boolean
  error?: string
  legend?: string
}

/** Checkbox list of roles. Choosing is limited for convenience; the backend decides what may be granted. */
export function RolePicker({ roles, selected, onChange, actorPermissions, disabled = false, error, legend = 'Roles' }: RolePickerProps) {
  function toggle(name: string, checked: boolean) {
    onChange(checked ? [...selected, name] : selected.filter((role) => role !== name))
  }
  return (
    <fieldset aria-invalid={error ? true : undefined} aria-describedby={error ? 'role-picker-error' : undefined}>
      <legend className="text-sm font-medium text-slate-700">{legend}</legend>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        {roles.map((role) => {
          const grantable = canGrantRole(actorPermissions, role)
          return (
            <Checkbox
              key={role.name}
              label={roleLabel(role.name)}
              hint={grantable ? role.description : 'Grants permissions you do not hold'}
              checked={selected.includes(role.name)}
              disabled={disabled || !grantable}
              onChange={(event) => toggle(role.name, event.target.checked)}
            />
          )
        })}
      </div>
      {error && (
        <p id="role-picker-error" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
    </fieldset>
  )
}
