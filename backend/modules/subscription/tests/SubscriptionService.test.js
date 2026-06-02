/**
 * RED: services/SubscriptionService.js 测试
 * computeLevelChange 必须测试矩阵全 6 场景
 *
 * 等级优先级：BASIC(0) < TEAM(10) < CLUB(20)
 */
const assert = require('assert');

const ERRORS = require('../config/error-codes');

let SubscriptionService;
try {
  SubscriptionService = require('../services/SubscriptionService');
} catch (e) {
  assert.fail('services/SubscriptionService.js 不存在: ' + e.message);
}

// 辅助函数：从 paidAt 加 N 天
const addDays = (dateStr, n) => {
  const d = new Date(dateStr);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const PAID_AT = '2026-04-24'; // 模拟支付日期

console.log('测试 SubscriptionService.computeLevelChange（6 场景）...');

// 场景 1: BASIC → TEAM_MONTHLY
// newEndDate = paidAt + 30天
{
  const result = SubscriptionService.computeLevelChange({
    currentLevel: 'BASIC',
    currentEndDate: null,
    buyLevel: 'TEAM',
    durationDays: 30,
    paidAt: PAID_AT
  });
  const expected = addDays(PAID_AT, 30);
  assert.strictEqual(result.newEndDate, expected, `场景1 newEndDate 不符: ${result.newEndDate} !== ${expected}`);
  assert.strictEqual(result.newLevel, 'TEAM');
  console.log(`  ✅ 场景1: BASIC → TEAM_MONTHLY, newEndDate=${result.newEndDate}`);
}

// 场景 2: BASIC → CLUB_YEARLY
// newEndDate = paidAt + 365天
{
  const result = SubscriptionService.computeLevelChange({
    currentLevel: 'BASIC',
    currentEndDate: null,
    buyLevel: 'CLUB',
    durationDays: 365,
    paidAt: PAID_AT
  });
  const expected = addDays(PAID_AT, 365);
  assert.strictEqual(result.newEndDate, expected, `场景2 newEndDate 不符: ${result.newEndDate}`);
  assert.strictEqual(result.newLevel, 'CLUB');
  console.log(`  ✅ 场景2: BASIC → CLUB_YEARLY, newEndDate=${result.newEndDate}`);
}

// 场景 3: TEAM 未过期 → TEAM_MONTHLY（续期）
// newEndDate = max(currentEnd, paidAt) + durationDays
// currentEnd > paidAt，所以 newEndDate = currentEnd + 30
{
  const currentEndDate = '2026-05-10'; // 未来日期
  const result = SubscriptionService.computeLevelChange({
    currentLevel: 'TEAM',
    currentEndDate,
    buyLevel: 'TEAM',
    durationDays: 30,
    paidAt: PAID_AT
  });
  const expected = addDays(currentEndDate, 30); // max(currentEnd, paidAt)=currentEnd
  assert.strictEqual(result.newEndDate, expected, `场景3 newEndDate 不符: ${result.newEndDate} !== ${expected}`);
  assert.strictEqual(result.newLevel, 'TEAM');
  console.log(`  ✅ 场景3: TEAM续期, newEndDate=${result.newEndDate}`);
}

// 场景 4: TEAM 未过期 → CLUB_MONTHLY（升级）
// newEndDate = paidAt + 30天（TEAM 剩余天数作废）
{
  const currentEndDate = '2026-05-10';
  const result = SubscriptionService.computeLevelChange({
    currentLevel: 'TEAM',
    currentEndDate,
    buyLevel: 'CLUB',
    durationDays: 30,
    paidAt: PAID_AT
  });
  const expected = addDays(PAID_AT, 30);
  assert.strictEqual(result.newEndDate, expected, `场景4 newEndDate 不符: ${result.newEndDate} !== ${expected}`);
  assert.strictEqual(result.newLevel, 'CLUB');
  assert.ok(result.teamDaysForfeited > 0, '升级时 TEAM 剩余天数应该被记录为作废');
  console.log(`  ✅ 场景4: TEAM→CLUB升级, newEndDate=${result.newEndDate}, 作废天数=${result.teamDaysForfeited}`);
}

// 场景 5: CLUB 未过期 → CLUB_YEARLY（续期）
// newEndDate = max(currentEnd, paidAt) + 365天
{
  const currentEndDate = '2026-06-01';
  const result = SubscriptionService.computeLevelChange({
    currentLevel: 'CLUB',
    currentEndDate,
    buyLevel: 'CLUB',
    durationDays: 365,
    paidAt: PAID_AT
  });
  const expected = addDays(currentEndDate, 365);
  assert.strictEqual(result.newEndDate, expected, `场景5 newEndDate 不符: ${result.newEndDate} !== ${expected}`);
  assert.strictEqual(result.newLevel, 'CLUB');
  console.log(`  ✅ 场景5: CLUB续期, newEndDate=${result.newEndDate}`);
}

// 场景 6: CLUB 未过期 → TEAM_MONTHLY（降级）→ 抛出 SUB_DOWNGRADE_NOT_ALLOWED
{
  let threw = false;
  try {
    SubscriptionService.computeLevelChange({
      currentLevel: 'CLUB',
      currentEndDate: '2026-06-01',
      buyLevel: 'TEAM',
      durationDays: 30,
      paidAt: PAID_AT
    });
  } catch (err) {
    threw = true;
    assert.strictEqual(err.code, ERRORS.SUB_DOWNGRADE_NOT_ALLOWED,
      `场景6 应抛出 SUB_DOWNGRADE_NOT_ALLOWED，实际: ${err.code}`);
  }
  assert.ok(threw, '场景6 必须抛出异常');
  console.log('  ✅ 场景6: CLUB→TEAM降级，正确抛出 SUB_DOWNGRADE_NOT_ALLOWED');
}

console.log('✅ computeLevelChange 所有 6 个场景通过');
