/**
 * 套餐种子数据
 * type: 'SUBSCRIPTION'（按等级订阅）| 'AI_PACK'（AI 分析次数包）
 * priceCents: 全用整数分
 * durationDays: 天数（30/365）；AI_PACK 为 null（永不过期）
 */
const PLANS = [
  {
    planId: 'AI_ANALYSIS_PACK_5',
    type: 'AI_PACK',
    level: null,
    aiCredits: 5,
    durationDays: null,
    priceCents: 100,
    name: 'AI分析包（5点）',
    active: true,
    sort: 5
  },
  {
    planId: 'AI_ANALYSIS_PACK_50',
    type: 'AI_PACK',
    level: null,
    aiCredits: 50,
    durationDays: null,
    priceCents: 1000,
    name: 'AI分析包（50点）',
    active: true,
    sort: 6
  },
  {
    planId: 'TEAM_MONTHLY',
    level: 'TEAM',
    durationDays: 30,
    priceCents: 1990,
    name: '球队月度会员',
    active: true,
    sort: 10
  },
  {
    planId: 'TEAM_YEARLY',
    level: 'TEAM',
    durationDays: 365,
    priceCents: 19900,
    name: '球队年度会员',
    active: true,
    sort: 20
  },
  {
    planId: 'CLUB_MONTHLY',
    level: 'CLUB',
    durationDays: 30,
    priceCents: 3990,
    name: '俱乐部月度会员',
    active: true,
    sort: 30
  },
  {
    planId: 'CLUB_YEARLY',
    level: 'CLUB',
    durationDays: 365,
    priceCents: 39900,
    name: '俱乐部年度会员',
    active: true,
    sort: 40
  }
];

module.exports = PLANS;
