import { type FormEvent, useId, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { ApiError } from '@/services/api-error'
import { useAuth } from '../auth-context'
import type { LoginRedirectState } from '../components/ProtectedRoute'
import { EnrollStep } from '../mfa/components/EnrollStep'
import { VerifyStep } from '../mfa/components/VerifyStep'
import type { MfaChallenge } from '../types'

interface FieldErrors {
  email?: string
  password?: string
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function validate(email: string, password: string): FieldErrors {
  const errors: FieldErrors = {}
  if (!email.trim()) errors.email = 'Enter your email address.'
  else if (!EMAIL_PATTERN.test(email.trim())) errors.email = 'Enter a valid email address.'
  if (!password) errors.password = 'Enter your password.'
  else if (password.length > 128) errors.password = 'Password is too long.'
  return errors
}

/**
 * Every message here is written by the frontend: backend error text is never displayed.
 * 401 covers wrong password, unknown email and disabled accounts alike (the backend does
 * not say which).
 */
function describeError(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Sign-in failed. Please try again.'
  if (error.kind === 'network' || error.kind === 'timeout') return error.message
  if (error.status === 401) return 'Invalid email or password.'
  if (error.status === 429) return 'Too many sign-in attempts. Please wait a few minutes and try again.'
  if (error.status === 422) return 'Check your email address and password.'
  if (error.code === 'mfa_unavailable') {
    return 'Multi-factor authentication is not available right now, so you cannot sign in. Please try again later.'
  }
  if (error.code === 'csrf_rejected') return 'Sign-in was blocked by a security check. Reload the page and try again.'
  if (error.status !== undefined && error.status >= 500) {
    return 'The service is temporarily unavailable. Please try again shortly.'
  }
  return 'Sign-in failed. Please try again.'
}

const CARD = 'mx-auto max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-sm'

/**
 * Sign-in: the password, then the multi-factor step if the backend asks for one. The challenge is kept
 * only in this component's memory (never in the URL, history or storage): leaving or reloading the page
 * drops it, and the user stays signed out until the backend has returned a session.
 */
export function LoginPage() {
  const { state, signIn } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const redirect = (location.state ?? {}) as LoginRedirectState
  const destination = redirect.from && redirect.from !== '/login' ? redirect.from : '/'

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [challenge, setChallenge] = useState<MfaChallenge | null>(null)
  const ids = { email: useId(), password: useId(), emailError: useId(), passwordError: useId() }

  if (state.status === 'authenticated') {
    return <Navigate to={destination} replace />
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const errors = validate(email, password)
    setFieldErrors(errors)
    setFormError(null)
    if (errors.email || errors.password) return

    setSubmitting(true)
    try {
      const next = await signIn(email.trim(), password)
      if (next) {
        setPassword('')
        setChallenge(next)
      } else {
        navigate(destination, { replace: true })
      }
    } catch (error) {
      setFormError(describeError(error))
      setPassword('')
    } finally {
      setSubmitting(false)
    }
  }

  if (challenge) {
    const Step = challenge.kind === 'verify' ? VerifyStep : EnrollStep
    return (
      <section className={CARD}>
        <Step
          challengeToken={challenge.challengeToken}
          onRestart={(message) => {
            setChallenge(null)
            setFormError(message ?? null)
          }}
        />
      </section>
    )
  }

  return (
    <section className={CARD}>
      <h1 className="text-xl font-semibold text-slate-900">Sign in</h1>

      {redirect.reason === 'expired' && !formError && (
        <p role="status" className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Your session has expired. Please sign in again.
        </p>
      )}
      {redirect.reason === 'mfa_required' && !formError && (
        <p role="status" className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Your account needs multi-factor authentication. Please sign in again to continue.
        </p>
      )}
      {formError && (
        <p role="alert" className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {formError}
        </p>
      )}

      <form className="mt-4 space-y-4" onSubmit={handleSubmit} noValidate>
        <div>
          <label htmlFor={ids.email} className="block text-sm font-medium text-slate-700">
            Email
          </label>
          <Input
            id={ids.email}
            type="email"
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={fieldErrors.email ? true : undefined}
            aria-describedby={fieldErrors.email ? ids.emailError : undefined}
            className="mt-1"
          />
          {fieldErrors.email && (
            <p id={ids.emailError} className="mt-1 text-sm text-red-600">
              {fieldErrors.email}
            </p>
          )}
        </div>

        <div>
          <label htmlFor={ids.password} className="block text-sm font-medium text-slate-700">
            Password
          </label>
          <Input
            id={ids.password}
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-invalid={fieldErrors.password ? true : undefined}
            aria-describedby={fieldErrors.password ? ids.passwordError : undefined}
            className="mt-1"
          />
          {fieldErrors.password && (
            <p id={ids.passwordError} className="mt-1 text-sm text-red-600">
              {fieldErrors.password}
            </p>
          )}
        </div>

        <Button type="submit" className="w-full" disabled={submitting}>
          {submitting ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
    </section>
  )
}
