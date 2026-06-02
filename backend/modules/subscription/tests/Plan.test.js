/**
 * RED: domain/Plan.js 测试
 * 使用 mock db 验证 findActive / findByPlanId
 */
const assert = require('assert');

// 构造 mock db
const MOCK_PLANS = [
  { planId: 'TEAM_MONTHLY', level: 'TEAM', durationDays: 30, priceCents: 1990, active: true, sort: 10 },
  { planId: 'TEAM_YEARLY',  level: 'TEAM', durationDays: 365, priceCents: 19900, active: true, sort: 20 },
  { planId: 'CLUB_MONTHLY', level: 'CLUB', durationDays: 30, priceCents: 3990, active: true, sort: 30 },
  { planId: 'CLUB_YEARLY',  level: 'CLUB', durationDays: 365, priceCents: 39900, active: true, sort: 40 },
  { planId: 'LEGACY_PLAN',  level: 'TEAM', durationDays: 30, priceCents: 999, active: false, sort: 99 }
];

const mockDb = {
  collection: (name) => ({
    where: (cond) => ({
      orderBy: (field, dir) => ({
        get: async () => {
          let data = MOCK_PLANS;
          if (cond && cond.active !== undefined) {
            data = data.filter(p => p.active === cond.active);
          }
          return { data };
        }
      }),
      get: async () => {
        let data = MOCK_PLANS;
        if (cond && cond.planId !== undefined) {
          data = data.filter(p => p.planId === cond.planId);
        }
        return { data };
      }
    })
  })
};

// 注入 mock db 到 runtime
const runtime = require('../runtime');
runtime.init({ db: mockDb });

let Plan;
try {
  Plan = require('../domain/Plan');
} catch (e) {
  assert.fail('domain/Plan.js 不存在，需要创建: ' + e.message);
}

async function runTests() {
  console.log('测试 domain/Plan.js ...');

  // findActive: 只返回 active=true 的套餐
  const activePlans = await Plan.findActive();
  assert.strictEqual(activePlans.length, 4, 'findActive 应该返回 4 个有效套餐');
  activePlans.forEach(p => {
    assert.strictEqual(p.active, true, '每个套餐的 active 必须为 true');
  });
  console.log('  ✅ findActive 返回正确数量');

  // findByPlanId: 找到存在的套餐
  const plan = await Plan.findByPlanId('TEAM_MONTHLY');
  assert.ok(plan, 'findByPlanId 应该返回套餐');
  assert.strictEqual(plan.planId, 'TEAM_MONTHLY');
  assert.strictEqual(plan.priceCents, 1990);
  console.log('  ✅ findByPlanId 找到正确套餐');

  // findByPlanId: 找不到时返回 null
  const notFound = await Plan.findByPlanId('NONEXISTENT');
  assert.strictEqual(notFound, null, 'findByPlanId 找不到时应返回 null');
  console.log('  ✅ findByPlanId 找不到时返回 null');

  console.log('✅ domain/Plan.js 所有测试通过');
}

runTests().catch(err => {
  console.error('测试失败:', err);
  process.exit(1);
});
