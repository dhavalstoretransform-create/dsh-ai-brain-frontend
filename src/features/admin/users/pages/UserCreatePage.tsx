import { type FormEvent, useId, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { ErrorState } from '@/components/ui/ErrorState'
import { fieldAria } from '@/components/ui/field-aria'
import { FormField as Field } from '@/components/ui/FormField'
import { Input } from '@/components/ui/Input'
import { PageHeader } from '@/components/ui/PageHeader'
import { Spinner } from '@/components/ui/Spinner'
import { useToast } from '@/components/ui/toast-context'
import { useAuth } from '@/features/authentication/auth-context'
import { useResource } from '@/hooks/useResource'
import { canGrantRole } from '../../access'
import { type UserField, describeAdminError, fieldErrors, resyncAfterForbidden } from '../../errors'
import { listRoles } from '../../roles/api'
import { createUser } from '../api'
import { RolePicker } from '../components/RolePicker'

const DEFAULT_ROLE = 'member'

/**
 * Create an account (users.create). The password is kept only in this form's state and sent once;
 * it is never stored, logged or put in a URL. The backend applies its password policy and decides
 * which roles the signed-in user may grant.
 */
export function UserCreatePage() {
  const { state: auth, hasPermission } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const canReadRoles = hasPermission('roles.read')
  const actorPermissions = auth.status === 'authenticated' ? auth.user.permissions : []
  const ids = { email: useId(), first: useId(), last: useId(), password: useId(), confirm: useId() }

  const roles = useResource((signal) => (canReadRoles ? listRoles(signal) : Promise.resolve(null)), String(canReadRoles))
  const [email, setEmail] = useState('')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [isVerified, setIsVerified] = useState(false)
  const [chosen, setChosen] = useState<string[] | null>(null)
  const [errors, setErrors] = useState<Partial<Record<UserField | 'confirm', string>>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const roleList = roles.state.data
  // Default to the member role when it can be granted; the backend applies it when roles are omitted.
  const defaultRoles = roleList?.some((role) => role.name === DEFAULT_ROLE && canGrantRole(actorPermissions, role))
    ? [DEFAULT_ROLE]
    : []
  const selectedRoles = chosen ?? defaultRoles

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const found: typeof errors = {}
    if (!firstName.trim()) found.firstName = 'Enter a first name.'
    if (!lastName.trim()) found.lastName = 'Enter a last name.'
    if (!email.trim()) found.email = 'Enter an email address.'
    if (!password) found.password = 'Enter a password.'
    else if (password !== confirm) found.confirm = 'The passwords do not match.'
    if (roleList && selectedRoles.length === 0) found.roles = 'Choose at least one role.'
    setErrors(found)
    setFormError(null)
    if (Object.keys(found).length > 0) return

    setBusy(true)
    try {
      const user = await createUser({
        email: email.trim(),
        password,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        roles: roleList ? selectedRoles : undefined,
        isVerified,
      })
      setPassword('')
      setConfirm('')
      toast.show('User created.')
      navigate(`/admin/users/${encodeURIComponent(user.id)}`, { replace: true })
    } catch (error) {
      setErrors(fieldErrors(error))
      setFormError(describeAdminError(error, 'create-user'))
      resyncAfterForbidden(error)
      setBusy(false)
    }
  }

  const invalid = (field: keyof typeof errors, id: string, hint = false) => fieldAria(id, errors[field], hint)

  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader title="New user" description="Create an account. There is no public sign-up." />
      <form noValidate onSubmit={handleSubmit} className="space-y-6 rounded-lg border border-slate-200 bg-white p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id={ids.first} label="First name" error={errors.firstName}>
            <Input id={ids.first} value={firstName} maxLength={100} autoComplete="off" onChange={(e) => setFirstName(e.target.value)} {...invalid('firstName', ids.first)} />
          </Field>
          <Field id={ids.last} label="Last name" error={errors.lastName}>
            <Input id={ids.last} value={lastName} maxLength={100} autoComplete="off" onChange={(e) => setLastName(e.target.value)} {...invalid('lastName', ids.last)} />
          </Field>
        </div>
        <Field id={ids.email} label="Email" error={errors.email}>
          <Input id={ids.email} type="email" value={email} maxLength={320} autoComplete="off" onChange={(e) => setEmail(e.target.value)} {...invalid('email', ids.email)} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id={ids.password}
            label="Password"
            error={errors.password}
            hint="The server checks the password policy: use a long passphrase that does not contain the email name."
          >
            <Input
              id={ids.password}
              type="password"
              value={password}
              maxLength={128}
              autoComplete="new-password"
              onChange={(e) => setPassword(e.target.value)}
              {...invalid('password', ids.password, true)}
            />
          </Field>
          <Field id={ids.confirm} label="Confirm password" error={errors.confirm}>
            <Input
              id={ids.confirm}
              type="password"
              value={confirm}
              maxLength={128}
              autoComplete="new-password"
              onChange={(e) => setConfirm(e.target.value)}
              {...invalid('confirm', ids.confirm)}
            />
          </Field>
        </div>

        {canReadRoles ? (
          roles.state.status === 'error' ? (
            <ErrorState message={describeAdminError(roles.state.error, 'load-roles')} onRetry={roles.reload} />
          ) : roleList ? (
            <RolePicker
              roles={roleList}
              selected={selectedRoles}
              onChange={setChosen}
              actorPermissions={actorPermissions}
              disabled={busy}
              error={errors.roles}
            />
          ) : (
            <Spinner label="Loading roles" />
          )
        ) : (
          <p className="text-sm text-slate-600">The new user gets the default role. You need permission to view roles to choose others.</p>
        )}

        <Checkbox
          label="Email address verified"
          hint="Records that the address is known to belong to this person."
          checked={isVerified}
          onChange={(e) => setIsVerified(e.target.checked)}
        />

        {formError && (
          <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            {formError}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={() => navigate('/admin/users')} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || (canReadRoles && !roleList)}>
            {busy ? 'Creating…' : 'Create user'}
          </Button>
        </div>
      </form>
    </div>
  )
}
