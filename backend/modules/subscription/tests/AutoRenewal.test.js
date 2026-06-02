
/**
 * 自动续费定时任务测试
 */
const assert = require('assert');

// 1. Mock DB
const mockDb = {
  command: { lt: (v) => ({ $lt: v }), gt: (v) => ({ $gt: v }) },
  collection: (name) => ({
    where: (cond) => ({
      get: async () => {
        if (name === 'sub_subscriptions') {
          return { data: [{ userId: 'user1', planId: 'TEAM_ENTRUST', contractId: 'WX123', level: 'TEAM', endDate: '2026-05-03', autoRenew: true }] };
        }
        if (name === 'sub_plans') {
          return { data: [{ planId: 'TEAM_ENTRUST', priceCents: 1990, level: 'TEAM', durationDays: 30 }] };
        }
        return { data: [] };
      }
    }),
    add: async () => ({ _id: 'mock_id' })
  })
};

// 2. Mock WeChat API
const appliedDeductions = [];
const wechatApiMock = {
  applyEntrustDeduction: async (params) => {
    appliedDeductions.push(params);
    return { success: true, out_trade_no: params.outTradeNo };
  }
};

// Injection
require.cache[require.resolve('../../../utils/db')] = {
  exports: { mongoDb: {}, mongoClient: {}, db: mockDb }
};
require.cache[require.resolve('../../../utils/wechat-api')] = {
  exports: wechatApiMock
};

const SubscriptionService = require('../services/SubscriptionService');
const runtime = require('../runtime');
runtime.init({ db: mockDb });

async function runTests() {
  console.log('测试 SubscriptionService.processAutoRenewals ...');

  try {
    assert.strictEqual(typeof SubscriptionService.processAutoRenewals, 'function', '应导出 processAutoRenewals');

    const result = await SubscriptionService.processAutoRenewals();

    assert.strictEqual(result.processed, 1);
    assert.strictEqual(appliedDeductions.length, 1);
    assert.strictEqual(appliedDeductions[0].contractId, 'WX123');

    console.log('  ✅ 测试1: 正常扫描并触发扣款');

  } catch (e) {
    console.error('  ❌ 测试失败:', e.message);
    process.exit(1);
  }

  console.log('✅ 所有自动续费测试通过');
}

runTests();
