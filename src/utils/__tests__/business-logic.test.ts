import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { normalizeLevel, isAccountActive, buildQuotaKey } from '../business-logic'
import type { User } from '../../types/models/user'

// ── normalizeLevel ────────────────────────────────────────────────────────────

describe('normalizeLevel', () => {
  it('returns BASIC for null', () => {
    expect(normalizeLevel(null)).toBe('BASIC')
  })

  it('returns BASIC for undefined', () => {
    expect(normalizeLevel(undefined)).toBe('BASIC')
  })

  it('returns BASIC for empty string', () => {
    expect(normalizeLevel('')).toBe('BASIC')
  })

  it('returns BASIC for unknown level', () => {
    expect(normalizeLevel('UNKNOWN')).toBe('BASIC')
  })

  it('returns BASIC unchanged', () => {
    expect(normalizeLevel('BASIC')).toBe('BASIC')
  })

  it('returns TRIAL unchanged', () => {
    expect(normalizeLevel('TRIAL')).toBe('TRIAL')
  })

  it('returns TEAM unchanged', () => {
    expect(normalizeLevel('TEAM')).toBe('TEAM')
  })

  it('returns CLUB unchanged', () => {
    expect(normalizeLevel('CLUB')).toBe('CLUB')
  })

  it('maps legacy PRO to TEAM', () => {
    expect(normalizeLevel('PRO')).toBe('TEAM')
  })

  it('maps legacy ELITE to CLUB', () => {
    expect(normalizeLevel('ELITE')).toBe('CLUB')
  })

  it('returns BASIC when non-BASIC level has expired endDate', () => {
    expect(normalizeLevel('TRIAL', '2020-01-01')).toBe('BASIC')
  })

  it('returns level when non-BASIC level has future endDate', () => {
    const futureDate = new Date(Date.now() + 30 * 86400 * 1000)
      .toISOString().slice(0, 10)
    expect(normalizeLevel('TRIAL', futureDate)).toBe('TRIAL')
  })

  it('BASIC ignores endDate even if expired', () => {
    expect(normalizeLevel('BASIC', '2020-01-01')).toBe('BASIC')
  })
})

// ── isAccountActive ───────────────────────────────────────────────────────────

function makeUser(overrides: Partial<User> = {}): User {
  return {
    _id: 'id1',
    uid: 'u_test',
    identities: {},
    account_level: 'BASIC',
    ...overrides,
  }
}

describe('isAccountActive', () => {
  it('returns false for null user', () => {
    expect(isAccountActive(null)).toBe(false)
  })

  it('returns false for undefined user', () => {
    expect(isAccountActive(undefined)).toBe(false)
  })

  it('returns true for BASIC user (no end_date required)', () => {
    expect(isAccountActive(makeUser({ account_level: 'BASIC' }))).toBe(true)
  })

  it('returns false for TRIAL user without end_date', () => {
    expect(isAccountActive(makeUser({ account_level: 'TRIAL', end_date: null }))).toBe(false)
  })

  it('returns true for TRIAL user with future end_date', () => {
    const future = new Date(Date.now() + 30 * 86400 * 1000).toISOString().slice(0, 10)
    expect(isAccountActive(makeUser({ account_level: 'TRIAL', end_date: future }))).toBe(true)
  })

  it('returns false for TRIAL user with past end_date', () => {
    expect(isAccountActive(makeUser({ account_level: 'TRIAL', end_date: '2020-01-01' }))).toBe(false)
  })

  it('returns false for TRIAL user with malformed end_date', () => {
    expect(isAccountActive(makeUser({ account_level: 'TRIAL', end_date: 'not-a-date' }))).toBe(false)
  })

  it('returns true for TEAM user with future end_date', () => {
    const future = new Date(Date.now() + 30 * 86400 * 1000).toISOString().slice(0, 10)
    expect(isAccountActive(makeUser({ account_level: 'TEAM', end_date: future }))).toBe(true)
  })
})

// ── buildQuotaKey ─────────────────────────────────────────────────────────────

describe('buildQuotaKey', () => {
  const now = new Date('2026-05-28T06:00:00Z') // UTC+8 = 2026-05-28

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(now)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns featureId unchanged when no featureConfig', () => {
    expect(buildQuotaKey('ai_analysis')).toBe('ai_analysis')
  })

  it('returns featureId unchanged when featureConfig has no period', () => {
    expect(buildQuotaKey('ai_analysis', {})).toBe('ai_analysis')
  })

  it('appends year and month for monthly period', () => {
    expect(buildQuotaKey('ai_analysis', { period: 'monthly' })).toBe('ai_analysis_2026_05')
  })

  it('appends year, month and day for daily period', () => {
    expect(buildQuotaKey('ai_analysis', { period: 'daily' })).toBe('ai_analysis_2026_05_28')
  })

  it('pads month with leading zero', () => {
    vi.setSystemTime(new Date('2026-01-05T06:00:00Z'))
    expect(buildQuotaKey('feature', { period: 'monthly' })).toBe('feature_2026_01')
  })

  it('pads day with leading zero', () => {
    vi.setSystemTime(new Date('2026-01-05T06:00:00Z'))
    expect(buildQuotaKey('feature', { period: 'daily' })).toBe('feature_2026_01_05')
  })
})
