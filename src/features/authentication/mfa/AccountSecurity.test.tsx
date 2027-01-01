import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { InternalAxiosRequestConfig } from 'axios'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { apiClient } from '@/services/api-client'
import { respond } from '@/test/auth-fixtures'
import { AccountSecurity } from './components/AccountSecurity'

const user = userEvent.setup({ delay: null })
const original = apiClient.defaults.adapter
const CODES = ['k7m2p-x9qrt', 'abcde-23456']
let mfa: { enabled: boolean; required: boolean; recovery_codes_remaining: number }
let handle: (config: InternalAxiosRequestConfig) => ReturnType<typeof respond>
let posts: { url: string; body: unknown }[]

beforeEach(() => {
  mfa = { enabled: false, required: false, recovery_codes_remaining: 0 }
  posts = []
  handle = (config) => respond(config, 404)
  apiClient.defaults.adapter = (config) => {
    if (config.method === 'get') return respond(config, 200, mfa)
    posts.push({ url: config.url!, body: JSON.parse(config.data as string) })
    return handle(config)
  }
})
afterEach(() => {
  apiClient.defaults.adapter = original
})

const click = async (name: string) => user.click(await screen.findByRole('button', { name }))
const fail = (status: number, field?: string) => (config: InternalAxiosRequestConfig) =>
  respond(config, status, { error: { code: 'x', message: 'BACKEND', details: field ? [{ field, message: 'BACKEND' }] : [] } })

describe('AccountSecurity', () => {
  it('sets up: password, QR code, first code, recovery codes', async () => {
    handle = (config) => {
      if (config.url === '/auth/mfa/enrollment') {
        return respond(config, 200, { secret: 'ABCDEFGH', otpauth_uri: 'otpauth://totp/x?secret=ABCDEFGH', expires_in: 600 })
      }
      mfa = { enabled: true, required: false, recovery_codes_remaining: 10 }
      return respond(config, 200, { recovery_codes: CODES })
    }
    render(<AccountSecurity />)
    await click('Set up')
    await user.type(screen.getByLabelText('Your password'), 'my-password')
    await click('Continue')
    expect(await screen.findByRole('img', { name: /QR code/ })).toBeInTheDocument()
    await user.type(screen.getByLabelText('Authenticator code'), '123456')
    await click('Confirm')
    expect(await screen.findByText(CODES[0]!)).toBeInTheDocument()
    await user.click(screen.getByLabelText('I have saved these recovery codes'))
    await click('Done')
    expect(await screen.findByText('On')).toBeInTheDocument()
    expect(screen.queryByText(CODES[0]!)).not.toBeInTheDocument()
    expect(posts).toEqual([
      { url: '/auth/mfa/enrollment', body: { password: 'my-password' } },
      { url: '/auth/mfa/enrollment/confirm', body: { code: '123456' } },
    ])
  })

  it('shows a wrong password next to its field and clears what was typed', async () => {
    handle = fail(422, 'password')
    render(<AccountSecurity />)
    await click('Set up')
    await user.type(screen.getByLabelText('Your password'), 'nope')
    await click('Continue')
    expect(await screen.findByText('That password is not correct.')).toBeInTheDocument()
    expect(screen.getByLabelText('Your password')).toHaveValue('')
    expect(screen.queryByText('BACKEND')).not.toBeInTheDocument()
  })

  it('does not offer to turn off a required factor', async () => {
    mfa = { enabled: true, required: true, recovery_codes_remaining: 2 }
    render(<AccountSecurity />)
    expect(await screen.findByText(/Your role requires it/)).toBeInTheDocument()
    expect(screen.getByText(/Get new ones before you run out/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Turn off' })).not.toBeInTheDocument()
  })

  it('gets new recovery codes with a current code', async () => {
    mfa = { enabled: true, required: true, recovery_codes_remaining: 1 }
    handle = (config) => respond(config, 200, { recovery_codes: CODES })
    render(<AccountSecurity />)
    await click('Get new recovery codes')
    expect(screen.getByText(/current recovery codes will stop working/)).toBeInTheDocument()
    await user.type(screen.getByLabelText('Current authenticator code'), '123456')
    await click('Get new codes')
    expect(await screen.findByText(CODES[1]!)).toBeInTheDocument()
    expect(posts).toEqual([{ url: '/auth/mfa/recovery-codes', body: { code: '123456' } }])
  })

  it('replaces the app with the password and a current code', async () => {
    mfa = { enabled: true, required: true, recovery_codes_remaining: 9 }
    handle = fail(422, 'code')
    render(<AccountSecurity />)
    await click('Use a different app')
    await user.type(screen.getByLabelText('Your password'), 'my-password')
    await user.type(screen.getByLabelText('Current authenticator code'), '123456')
    await click('Continue')
    expect(await screen.findByText(/That code was not accepted/)).toBeInTheDocument()
    expect(posts).toEqual([{ url: '/auth/mfa/enrollment', body: { password: 'my-password', code: '123456' } }])
  })

  it('turns off with the password and a current code', async () => {
    mfa = { enabled: true, required: false, recovery_codes_remaining: 9 }
    handle = (config) => {
      mfa = { enabled: false, required: false, recovery_codes_remaining: 0 }
      return respond(config, 204, '')
    }
    render(<AccountSecurity />)
    await click('Turn off')
    await user.type(screen.getByLabelText('Your password'), 'my-password')
    await user.type(screen.getByLabelText('Current authenticator code'), '123456')
    await click('Turn off')
    expect(await screen.findByText('Multi-factor authentication is off.')).toBeInTheDocument()
    expect(await screen.findByText('Off')).toBeInTheDocument()
  })

  it('shows nothing when the backend has no multi-factor authentication', async () => {
    apiClient.defaults.adapter = (config) => respond(config, 404)
    const { container } = render(<AccountSecurity />)
    await expect.poll(() => container.innerHTML).toBe('')
  })

  it('offers a retry when the status cannot be loaded', async () => {
    apiClient.defaults.adapter = (config) => respond(config, 500)
    render(<AccountSecurity />)
    expect(await screen.findByRole('alert')).toHaveTextContent('temporarily unavailable')
    apiClient.defaults.adapter = (config) => respond(config, 200, mfa)
    await click('Try again')
    expect(await screen.findByText('Off')).toBeInTheDocument()
  })
})
