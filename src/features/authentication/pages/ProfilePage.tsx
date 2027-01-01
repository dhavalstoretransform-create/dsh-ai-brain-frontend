import { UserProfile } from '../components/UserProfile'
import { AccountSecurity } from '../mfa/components/AccountSecurity'

export function ProfilePage() {
  return (
    <div className="space-y-6">
      <UserProfile />
      <AccountSecurity />
    </div>
  )
}
