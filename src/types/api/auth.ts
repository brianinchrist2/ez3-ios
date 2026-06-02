import type { User } from '../models/user'

export interface LoginResponse {
  success: boolean
  token?: string
  user?: User
  errCode?: string
  errMsg?: string
}

export interface AppleLoginPayload {
  identityToken: string
  authorizationCode?: string
  fullName?: {
    givenName?: string | null
    familyName?: string | null
  } | null
  email?: string | null
}
