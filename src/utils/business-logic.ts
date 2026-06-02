import type { AccountLevel, User } from '../types/models/user'
import { LEVEL_RANK, LEGACY_LEVEL_MAP } from '../constants/account'

export function normalizeLevel(level: string | null | undefined, endDate?: string | null): AccountLevel {
  if (!level) return 'BASIC'

  const mapped = (LEGACY_LEVEL_MAP[level] ?? level) as AccountLevel
  if (!(mapped in LEVEL_RANK)) return 'BASIC'

  if (mapped !== 'BASIC' && endDate) {
    const utc8Today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)
    if (String(endDate) < utc8Today) return 'BASIC'
  }

  return mapped
}

export function isAccountActive(user: User | null | undefined): boolean {
  if (!user) return false

  const level = normalizeLevel(user.account_level)
  if (level === 'BASIC') return true

  if (!user.end_date) return false

  const endDateStr = String(user.end_date)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(endDateStr)) return false

  const utc8Today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)
  return endDateStr >= utc8Today
}

interface FeatureConfig {
  period?: 'monthly' | 'daily'
}

export function buildQuotaKey(featureId: string, featureConfig?: FeatureConfig | null): string {
  if (!featureConfig || !featureConfig.period) return featureId

  const now = new Date(Date.now() + 8 * 3600 * 1000)
  const year = now.getUTCFullYear()
  const month = String(now.getUTCMonth() + 1).padStart(2, '0')

  if (featureConfig.period === 'monthly') {
    return `${featureId}_${year}_${month}`
  }

  if (featureConfig.period === 'daily') {
    const day = String(now.getUTCDate()).padStart(2, '0')
    return `${featureId}_${year}_${month}_${day}`
  }

  return featureId
}
