export type AccountLevel = 'BASIC' | 'TRIAL' | 'TEAM' | 'CLUB'

export interface UserIdentities {
  weixin?: string
  apple?: string
  phone?: string
}

export interface UserProfile {
  nickName?: string
  avatarUrl?: string
  gender?: number
  city?: string
  province?: string
  country?: string
}

export interface User {
  _id: string
  uid: string
  _openid?: string
  identities: UserIdentities
  profile?: UserProfile
  nickname?: string
  avatar?: string
  account_level: AccountLevel
  end_date?: string | null
  invite_code?: string
  stats?: {
    loginCount?: number
    tacticCount?: number
  }
  createTime?: number | string
  updateTime?: number | string
}

export interface UserSummary {
  uid: string
  nickname?: string
  avatar?: string
  account_level: AccountLevel
}
