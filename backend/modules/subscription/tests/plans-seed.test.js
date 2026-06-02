/**
 * RED: plans.seed.js 测试
 * 验证 4 档套餐数据结构完整性
 */
const assert = require('assert');

let PLANS;
try {
  PLANS = require('../config/plans.seed');
} catch (e) {
  assert.fail('plans.seed.js 不存在，需要创建');
}

console.log('测试 plans.seed.js ...');

assert.ok(Array.isArray(PLANS), '必须导出数组');
assert.strictEqual(PLANS.length, 4, '必须有 4 档套餐');

const REQUIRED_PLAN_IDS = ['TEAM_MONTHLY', 'TEAM_YEARLY', 'CLUB_MONTHLY', 'CLUB_YEARLY'];
const planIds = PLANS.map(p => p.planId);
REQUIRED_PLAN_IDS.forEach(id => {
  assert.ok(planIds.includes(id), `缺少套餐: ${id}`);
});

// 校验每个套餐的字段
PLANS.forEach(plan => {
  assert.ok(plan.planId, `planId 不能为空`);
  assert.ok(['TEAM', 'CLUB'].includes(plan.level), `level 必须是 TEAM 或 CLUB, 实际: ${plan.level}`);
  assert.ok(Number.isInteger(plan.durationDays) && plan.durationDays > 0, `durationDays 必须是正整数`);
  assert.ok(Number.isInteger(plan.priceCents) && plan.priceCents > 0, `priceCents 必须是正整数`);
  assert.ok(typeof plan.active === 'boolean', `active 必须是布尔值`);
});

// 校验具体价格
const byId = {};
PLANS.forEach(p => { byId[p.planId] = p; });

assert.strictEqual(byId['TEAM_MONTHLY'].priceCents, 1990);
assert.strictEqual(byId['TEAM_MONTHLY'].durationDays, 30);
assert.strictEqual(byId['TEAM_YEARLY'].priceCents, 19900);
assert.strictEqual(byId['TEAM_YEARLY'].durationDays, 365);
assert.strictEqual(byId['CLUB_MONTHLY'].priceCents, 3990);
assert.strictEqual(byId['CLUB_MONTHLY'].durationDays, 30);
assert.strictEqual(byId['CLUB_YEARLY'].priceCents, 39900);
assert.strictEqual(byId['CLUB_YEARLY'].durationDays, 365);

console.log('✅ plans.seed.js 所有测试通过');
