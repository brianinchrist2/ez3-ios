
/**
 * 委托代扣下单测试
 */
const assert = require('assert');

// 1. Mock DB
const mockDb = {
  command: { lt: (v) => ({ $lt: v }), gt: (v) => ({ $gt: v }) },
  collection: (name) => ({
    where: (cond) => ({
      get: async () => {
        if (name === 'sub_plans' && cond.planId === 'TEAM_ENTRUST') return { data: [{
          planId: 'TEAM_ENTRUST',
          level: 'TEAM',
          durationDays: 30,
          priceCents: 1990,
          active: true,
          name: 'TEAM 连续包月',
          isEntrust: true
        }] };
        if (name === 'sub_orders') return { data: [] };
        return { data: [] };
      }
    }),
    add: async () => ({ _id: 'mock_id' })
  })
};

// 2. Mock WeChat API
const MOCK_ENTRUST_RES = {
  preEntrustwebId: 'pre123',
  redirectAppid: 'wx_pay_official',
  redirectPath: 'pages/sign/index'
};

let capturedPreEntrustSignParams = null;
const wechatApiMock = {
  preEntrustSign: async (params) => {
    capturedPreEntrustSignParams = params;
    return MOCK_ENTRUST_RES;
  },
  verifyV3CallbackSignature: () => true,
  decryptV3Resource: (r) => r
};

// 测试环境变量
process.env.WXPAY_ENTRUST_PLAN_ID = 'plan_test_001';

// Injection BEFORE requiring OrderService
require.cache[require.resolve('../../../utils/db')] = {
  exports: { mongoDb: {}, mongoClient: { startSession: () => ({ withTransaction: (fn) => fn(), endSession: () => {} }) }, db: mockDb }
};
require.cache[require.resolve('../../../utils/wechat-api')] = {
  exports: wechatApiMock
};

const OrderService = require('../services/OrderService');

// Initialize runtime
const runtime = require('../runtime');
runtime.init({ db: mockDb });

async function runTests() {
  console.log('测试 OrderService.createEntrustOrder ...');

  try {
    // 预期：OrderService 应该导出了 createEntrustOrder
    assert.strictEqual(typeof OrderService.createEntrustOrder, 'function', 'OrderService.createEntrustOrder 应为函数');

    const res = await OrderService.createEntrustOrder({
      userId: 'user123',
      openid: 'oi123',
      planId: 'TEAM_ENTRUST',
      priceCents: 1990
    });

    assert.strictEqual(res.success, true);
    assert.strictEqual(res.preEntrustwebId, 'pre123');
    assert.strictEqual(res.redirectAppid, 'wx_pay_official');
    assert.strictEqual(res.redirectPath, 'pages/sign/index');
    // 旧字段不应暴露
    assert.strictEqual(res.mchId, undefined);
    assert.strictEqual(res.sign, undefined);
    // preEntrustSign 应使用 templateId 参数名（不是 planId）
    assert.ok(capturedPreEntrustSignParams, 'preEntrustSign 应被调用');
    assert.ok('templateId' in capturedPreEntrustSignParams, 'preEntrustSign 应接收 templateId 参数');
    assert.ok(!('planId' in capturedPreEntrustSignParams), 'preEntrustSign 不应接收旧的 planId 参数');
    console.log('  ✅ 测试1: 正常生成预签约订单');

  } catch (e) {
    console.error('  ❌ 测试失败:', e.message);
    process.exit(1);
  }

  // 测试2：缺少 WXPAY_ENTRUST_PLAN_ID 时应抛错
  console.log('测试2: 缺少环境变量时应抛错 ...');
  try {
    const savedEnv = process.env.WXPAY_ENTRUST_PLAN_ID;
    delete process.env.WXPAY_ENTRUST_PLAN_ID;

    let threw = false;
    try {
      await OrderService.createEntrustOrder({
        userId: 'user123',
        openid: 'oi123',
        planId: 'TEAM_ENTRUST',
        priceCents: 1990
      });
    } catch (err) {
      threw = true;
      assert.ok(err.message.includes('WXPAY_ENTRUST_PLAN_ID'), `错误消息应包含 WXPAY_ENTRUST_PLAN_ID，实际: ${err.message}`);
    }
    assert.ok(threw, '缺少 WXPAY_ENTRUST_PLAN_ID 时应抛出错误');

    // 恢复环境变量
    if (savedEnv !== undefined) process.env.WXPAY_ENTRUST_PLAN_ID = savedEnv;
    console.log('  ✅ 测试2: 缺少环境变量正确抛错');
  } catch (e) {
    console.error('  ❌ 测试2失败:', e.message);
    process.exit(1);
  }

  console.log('✅ 所有委托代扣下单测试通过');
}

runTests();
