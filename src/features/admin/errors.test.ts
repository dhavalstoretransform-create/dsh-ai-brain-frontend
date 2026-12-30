import { describe, expect, it } from 'vitest'
import { ApiError } from '@/services/api-error'
import { describeAdminError, fieldErrors } from './errors'

const SECRET = 'BACKEND INTERNAL TEXT'
const http = (status: number, details: { field: string; message: string }[] = []) =>
  new ApiError({ kind: 'http', status, code: 'x', message: SECRET, details })

describe('admin error wording', () => {
  it('never shows backend text', () => {
    for (const status of [400, 401, 403, 404, 409, 422, 429, 500, 503]) {
      for (const action of ['load-users', 'create-user', 'save-roles', 'set-status', 'save-permissions'] as const) {
        expect(describeAdminError(http(status), action)).not.toContain(SECRET)
      }
    }
  })

  it('explains a 409 by what was being done', () => {
    expect(describeAdminError(http(409), 'create-user')).toMatch(/email already exists/)
    expect(describeAdminError(http(409), 'save-profile')).toMatch(/email already exists/)
    expect(describeAdminError(http(409), 'set-status')).toMatch(/last active super admin/)
    expect(describeAdminError(http(409), 'save-roles')).toMatch(/last active super admin/)
  })

  it('maps validation fields to frontend messages, without the backend message', () => {
    const errors = fieldErrors(
      http(422, [
        { field: 'password', message: SECRET },
        { field: 'body.email', message: SECRET },
        { field: 'body.unknown', message: SECRET },
      ]),
    )
    expect(Object.keys(errors).sort()).toEqual(['email', 'password'])
    expect(JSON.stringify(errors)).not.toContain(SECRET)
    expect(fieldErrors(http(409))).toEqual({})
  })
})
