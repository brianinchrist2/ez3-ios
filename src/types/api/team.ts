import type { Team, TeamMember } from '../models/team'

export interface GetTeamResponse {
  success: boolean
  data?: Team
  members?: TeamMember[]
  errCode?: string
  errMsg?: string
}

export interface InviteMemberPayload {
  teamId: string
  inviteCode?: string
  uid?: string
}
