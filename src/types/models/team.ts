export type TeamRole = 'COMMANDER' | 'COACH' | 'PLAYER' | 'STAFF'

export type TeamType = 'official' | 'temp'

export interface TeamMember {
  _id: string
  teamId: string
  uid: string
  role: TeamRole
  nickname?: string
  avatar?: string
  joinTime?: number | string
}

export interface Team {
  _id: string
  name: string
  ownerId: string
  type?: TeamType
  sport?: string
  logo?: string
  description?: string
  memberCount?: number
  inviteCode?: string
  isPublic?: boolean
  createTime?: number | string
  updateTime?: number | string
}
