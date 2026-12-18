/** Must match the backend `Role` enum (app/modules/authentication/schemas.py). */
export type Role = 'admin' | 'editor' | 'member'

export interface AuthUser {
  id: string
  name: string
  roles: Role[]
}

export type AuthState =
  | { status: 'loading'; user: null }
  | { status: 'anonymous'; user: null }
  | { status: 'authenticated'; user: AuthUser }
