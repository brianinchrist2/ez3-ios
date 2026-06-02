import type { AccountLevel } from '../types/models/user'

export const ACCOUNT_LEVELS: AccountLevel[] = ['BASIC', 'TRIAL', 'TEAM', 'CLUB']

export const LEVEL_RANK: Record<AccountLevel, number> = {
  BASIC: 0,
  TRIAL: 1,
  TEAM: 2,
  CLUB: 3,
}

export const LEGACY_LEVEL_MAP: Record<string, AccountLevel> = {
  PRO: 'TEAM',
  ELITE: 'CLUB',
}

export const QUOTA_LIMITS: Record<AccountLevel, { maxTactics: number; maxTeams: number }> = {
  BASIC: { maxTactics: 15, maxTeams: 1 },
  TRIAL: { maxTactics: 20, maxTeams: 1 },
  TEAM: { maxTactics: 100, maxTeams: 5 },
  CLUB: { maxTactics: 9999, maxTeams: 10 },
}
