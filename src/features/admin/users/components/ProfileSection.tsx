import { type FormEvent, useId, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { fieldAria } from '@/components/ui/field-aria'
import { FormField } from '@/components/ui/FormField'
import { Input } from '@/components/ui/Input'
import { useToast } from '@/components/ui/toast-context'
import { refreshSession } from '@/services/auth-session'
import { type UserField, describeAdminError, fieldErrors, resyncAfterForbidden } from '../../errors'
import type { AdminUser, ProfileChanges } from '../../types'
import { updateProfile } from '../api'
import { Fact, Section } from './Section'

interface ProfileSectionProps {
  user: AdminUser
  canEdit: boolean
  isSelf: boolean
  onSaved: () => void
}

/** Name, email and verification. Saved without roles, so editing one's own profile is allowed. */
export function ProfileSection({ user, canEdit, isSelf, onSaved }: ProfileSectionProps) {
  const toast = useToast()
  const ids = { first: useId(), last: useId(), email: useId() }
  const [editing, setEditing] = useState(false)
  const [firstName, setFirstName] = useState(user.firstName)
  const [lastName, setLastName] = useState(user.lastName)
  const [email, setEmail] = useState(user.email)
  const [isVerified, setIsVerified] = useState(user.isVerified)
  const [errors, setErrors] = useState<Partial<Record<UserField, string>>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  function startEditing() {
    setFirstName(user.firstName)
    setLastName(user.lastName)
    setEmail(user.email)
    setIsVerified(user.isVerified)
    setErrors({})
    setFormError(null)
    setEditing(true)
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const found: typeof errors = {}
    if (!firstName.trim()) found.firstName = 'Enter a first name.'
    if (!lastName.trim()) found.lastName = 'Enter a last name.'
    if (!email.trim()) found.email = 'Enter an email address.'
    setErrors(found)
    setFormError(null)
    if (Object.keys(found).length > 0) return

    const changes: ProfileChanges = {}
    if (firstName.trim() !== user.firstName) changes.firstName = firstName.trim()
    if (lastName.trim() !== user.lastName) changes.lastName = lastName.trim()
    if (email.trim().toLowerCase() !== user.email) changes.email = email.trim()
    if (isVerified !== user.isVerified) changes.isVerified = isVerified
    if (Object.keys(changes).length === 0) {
      setEditing(false)
      return
    }

    setBusy(true)
    try {
      await updateProfile(user.id, changes)
      setEditing(false)
      toast.show('Profile saved.')
      onSaved()
      // The header shows the signed-in user's name: refresh it after editing one's own profile.
      if (isSelf) void refreshSession().catch(() => undefined)
    } catch (error) {
      setErrors(fieldErrors(error))
      setFormError(describeAdminError(error, 'save-profile'))
      resyncAfterForbidden(error)
    } finally {
      setBusy(false)
    }
  }

  if (!editing) {
    return (
      <Section
        title="Profile"
        actions={
          canEdit && (
            <Button variant="secondary" onClick={startEditing}>
              Edit profile
            </Button>
          )
        }
      >
        <dl className="grid gap-4 sm:grid-cols-2">
          <Fact label="First name">{user.firstName}</Fact>
          <Fact label="Last name">{user.lastName}</Fact>
          <Fact label="Email">{user.email}</Fact>
          <Fact label="Email verified">{user.isVerified ? 'Yes' : 'No'}</Fact>
        </dl>
      </Section>
    )
  }

  return (
    <Section title="Profile">
      <form noValidate onSubmit={handleSubmit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id={ids.first} label="First name" error={errors.firstName}>
            <Input id={ids.first} value={firstName} maxLength={100} onChange={(e) => setFirstName(e.target.value)} {...fieldAria(ids.first, errors.firstName)} />
          </FormField>
          <FormField id={ids.last} label="Last name" error={errors.lastName}>
            <Input id={ids.last} value={lastName} maxLength={100} onChange={(e) => setLastName(e.target.value)} {...fieldAria(ids.last, errors.lastName)} />
          </FormField>
        </div>
        <FormField id={ids.email} label="Email" error={errors.email}>
          <Input id={ids.email} type="email" value={email} maxLength={320} onChange={(e) => setEmail(e.target.value)} {...fieldAria(ids.email, errors.email)} />
        </FormField>
        <Checkbox label="Email address verified" checked={isVerified} onChange={(e) => setIsVerified(e.target.checked)} />
        {formError && (
          <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            {formError}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={() => setEditing(false)} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save profile'}
          </Button>
        </div>
      </form>
    </Section>
  )
}
