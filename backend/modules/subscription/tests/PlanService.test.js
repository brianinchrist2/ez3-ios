/**
 * RED: services/PlanService.js 测试
 */
const assert = require('assert');

const MOCK_PLANS = [
  { planId: 'TEAM_MONTHLY', level: 'TEAM', active: true, sort: 10 },
  { planId: 'CLUB_MONTHLY', level: 'CLUB', active: true, sort: 30 }
];

const mockDb = {
  collection: () => ({
    where: () => ({
      orderBy: () => ({
        get: async () => ({ data: MOCK_PLANS })
      })
    })
  })
};

const runtime = require('../runtime');
runtime.init({ db: mockDb });

let PlanService;
try {
  PlanService = require('../services/PlanService');
} catch (e) {
  assert.fail('services/PlanService.js 不存在: ' + e.message);
}

async function runTests() {
  console.log('测试 services/PlanService.js ...');

  const plans = await PlanService.listActivePlans();
  assert.ok(Array.isArray(plans), 'listActivePlans 必须返回数组');
  assert.strictEqual(plans.length, 2, '应返回 2 个套餐');
  plans.forEach(p => {
    assert.ok(p.planId, '每个套餐必须有 planId');
  });
  console.log('  ✅ listActivePlans 返回正确');

  console.log('✅ services/PlanService.js 所有测试通过');
}

runTests().catch(err => {
  console.error('测试失败:', err);
  process.exit(1);
});
