/**
 * services/OrderService.js 测试
 *
 * 测试内容：
 * 1. 套餐不存在 → 抛出 SUB_PLAN_NOT_FOUND
 * 2. 套餐未激活 → 抛出 SUB_PLAN_INACTIVE
 * 3. 金额不匹配 → 抛出 SUB_ORDER_AMOUNT_MISMATCH
 * 4. 正常下单 → 返回 { outTradeNo, payment, plan }
 * 5. handlePaymentCallback 重复回调 → 幂等返回 { errcode: 0 }
 * 6. handlePaymentCallback 金额不符 → 写 reconcile_mismatch 事件
 * 7. handlePaymentCallback 正常流程 → 事务写三表，返回 { errcode: 0 }
 */
const assert = require('assert');
const path = require('path');

const ERROR_CODES = require('../config/error-codes');
const BILLING_TYPES = require('../config/billing-event-types');

const ACTIVE_PLAN = {
  planId: 'TEAM_MONTHLY', level: 'TEAM', durationDays: 30,
  priceCents: 1990, active: true, name: 'TEAM 月付'
};
const INACTIVE_PLAN = {
  planId: 'OLD_PLAN', level: 'TEAM', durationDays: 30, priceCents: 999, active: false
};
const AI_PACK_PLAN = {
  planId: 'AI_ANALYSIS_PACK_5', type: 'AI_PACK', level: null,
  aiCredits: 5, durationDays: null, priceCents: 100, active: true, name: 'AI分析包（5点）'
};

const insertedOrders = [];
const insertedBillingEvents = [];

// mock db（支持 command.lt）
const mockDb = {
  command: { lt: (v) => ({ $lt: v }), gt: (v) => ({ $gt: v }) },
  collection: (name) => ({
    where: (cond) => ({
      get: async () => {
        if (name === 'sub_plans') {
          if (cond.planId === 'TEAM_MONTHLY')        return { data: [ACTIVE_PLAN] };
          if (cond.planId === 'OLD_PLAN')            return { data: [INACTIVE_PLAN] };
          if (cond.planId === 'AI_ANALYSIS_PACK_5') return { data: [AI_PACK_PLAN] };
          return { data: [] };
        }
        if (name === 'sub_orders') {
          // findExpiredPending 返回空（无历史 pending 订单）
          if (cond.status === 'PENDING') return { data: [] };
          return { data: [] };
        }
        return { data: [] };
      }
    }),
    add: async ({ data }) => {
      if (name === 'sub_orders') insertedOrders.push(data);
      if (name === 'sub_billing_events') insertedBillingEvents.push(data);
      return { _id: 'mock_id' };
    }
  })
};

// mock wechat-api（unifiedOrder / closeOrder / v3 callback helpers）
const MOCK_PAYMENT = { timeStamp: '1700000000', nonceStr: 'abc123', package: 'prepay_id=wx123', signType: 'RSA', paySign: 'sign' };
require.cache[require.resolve('../../../utils/wechat-api')] = {
  id: require.resolve('../../../utils/wechat-api'),
  filename: require.resolve('../../../utils/wechat-api'),
  loaded: true,
  exports: {
    unifiedOrder: async () => ({ payment: MOCK_PAYMENT }),
    closeOrder: async () => {},
    verifyV3CallbackSignature: () => true,
    decryptV3Resource: (resource) => resource._transaction
  }
};

// mock mongoClient + mongoDb（事务）
const transactionOps = [];
const mockSession = {
  withTransaction: async (fn) => {
    await fn();
    return;
  },
  endSession: async () => {}
};
const mockMongoDb = {
  collection: (name) => ({
    findOne: async (filter, opts) => null,
    updateOne: async (filter, update, opts) => {
      transactionOps.push({ op: 'updateOne', name, filter, update });
    },
    insertMany: async (docs, opts) => {
      (docs || []).forEach(d => transactionOps.push({ op: 'insertMany', name, doc: d }));
    },
    insertOne: async (doc, opts) => {
      transactionOps.push({ op: 'insertMany', name, doc });
    }
  })
};
require.cache[require.resolve('../../../utils/db')] = {
  id: require.resolve('../../../utils/db'),
  filename: require.resolve('../../../utils/db'),
  loaded: true,
  exports: {
    db:           mockDb,
    mongoClient:  { startSession: () => mockSession },
    mongoDb:      mockMongoDb,
    cloud:        {},
    runWithContext: async (fn) => fn()
  }
};

const runtime = require('../runtime');
runtime.init({ db: mockDb });

// 清除 OrderService 缓存（确保用 mock 版 db 和 wechat-api）
delete require.cache[require.resolve('../services/OrderService')];
const OrderService = require('../services/OrderService');

async function runTests() {
  console.log('测试 services/OrderService.js ...');

  // 测试 1: 套餐不存在
  {
    let threw = false;
    try {
      await OrderService.createOrder({ userId: 'u1', openid: 'o1', planId: 'GHOST', priceCents: 1990 });
    } catch (err) {
      threw = true;
      assert.strictEqual(err.code, ERROR_CODES.SUB_PLAN_NOT_FOUND);
    }
    assert.ok(threw);
    console.log('  ✅ 测试1: 套餐不存在 → SUB_PLAN_NOT_FOUND');
  }

  // 测试 2: 套餐未激活
  {
    let threw = false;
    try {
      await OrderService.createOrder({ userId: 'u1', openid: 'o1', planId: 'OLD_PLAN', priceCents: 999 });
    } catch (err) {
      threw = true;
      assert.strictEqual(err.code, ERROR_CODES.SUB_PLAN_INACTIVE);
    }
    assert.ok(threw);
    console.log('  ✅ 测试2: 套餐未激活 → SUB_PLAN_INACTIVE');
  }

  // 测试 3: 金额不匹配
  {
    let threw = false;
    try {
      await OrderService.createOrder({ userId: 'u1', openid: 'o1', planId: 'TEAM_MONTHLY', priceCents: 999 });
    } catch (err) {
      threw = true;
      assert.strictEqual(err.code, ERROR_CODES.SUB_ORDER_AMOUNT_MISMATCH);
    }
    assert.ok(threw);
    console.log('  ✅ 测试3: 金额不匹配 → SUB_ORDER_AMOUNT_MISMATCH');
  }

  // 测试 4: 正常下单（不传 userId，模拟前端实际调用）
  {
    insertedOrders.length = 0;
    const result = await OrderService.createOrder({
      openid: 'o_openid', planId: 'TEAM_MONTHLY', priceCents: 1990
    });
    assert.strictEqual(result.success, true, '应返回 success: true');
    assert.ok(result.outTradeNo, '应返回 outTradeNo');
    assert.ok(/^EZ_\d+_[A-Za-z0-9]{6}$/.test(result.outTradeNo), `outTradeNo 格式不对: ${result.outTradeNo}`);
    assert.deepStrictEqual(result.payment, MOCK_PAYMENT, '应返回 payment 参数');
    assert.ok(insertedOrders.length > 0, '应有订单落库');
    assert.strictEqual(insertedOrders[0].userId, 'o_openid', '落库的订单 userId 应等于 openid');
    console.log(`  ✅ 测试4: 正常下单 outTradeNo=${result.outTradeNo}`);
  }

  // 测试 5: handlePaymentCallback 重复回调（已有 transactionId）→ 幂等
  {
    const savedGet = mockDb.collection;
    mockDb.collection = (name) => ({
      ...savedGet(name),
      where: (cond) => ({
        get: async () => {
          if (cond.transactionId === 'TX_EXIST') return { data: [{ outTradeNo: 'EZ_1_abc', status: 'PAID' }] };
          return { data: [] };
        }
      }),
      add: savedGet(name).add
    });

    const result = await OrderService.handlePaymentCallback(
      { resource: { _transaction: { trade_state: 'SUCCESS', out_trade_no: 'EZ_1_abc', transaction_id: 'TX_EXIST', amount: { total: 1990 }, success_time: '2024-01-01T12:00:00+08:00' } } },
      {},
      ''
    );

    assert.strictEqual(result.code, 'SUCCESS');
    mockDb.collection = savedGet;
    console.log('  ✅ 测试5: 重复回调 → 幂等返回 { code: "SUCCESS" }');
  }

  // 测试 6: handlePaymentCallback 金额不符 → 写 reconcile_mismatch
  {
    transactionOps.length = 0;
    insertedBillingEvents.length = 0;

    // mock：transactionId 无重复，order 存在且 PENDING
    const savedGet = mockDb.collection;
    mockDb.collection = (name) => ({
      where: (cond) => ({
        get: async () => {
          if (cond.transactionId) return { data: [] }; // 无重复
          if (cond.outTradeNo === 'EZ_MISMATCH') return { data: [{ outTradeNo: 'EZ_MISMATCH', userId: 'u1', planId: 'TEAM_MONTHLY', priceCents: 1990, status: 'PENDING' }] };
          return { data: [] };
        }
      }),
      add: async ({ data }) => {
        insertedBillingEvents.push(data);
        return { _id: 'evt_id' };
      }
    });

    await OrderService.handlePaymentCallback(
      { resource: { _transaction: { trade_state: 'SUCCESS', out_trade_no: 'EZ_MISMATCH', transaction_id: 'TX_MISMATCH', amount: { total: 999 }, success_time: '2024-01-01T12:00:00+08:00' } } },
      {},
      ''
    );

    const mismatchEvent = insertedBillingEvents.find(e => e.eventType === BILLING_TYPES.RECONCILE_MISMATCH);
    assert.ok(mismatchEvent, '应写入 reconcile_mismatch 事件');
    mockDb.collection = savedGet;
    console.log('  ✅ 测试6: 金额不符 → 写 reconcile_mismatch 事件');
  }

  // 测试 7: handlePaymentCallback 正常支付 → 事务写三表
  {
    transactionOps.length = 0;

    const savedGet = mockDb.collection;
    mockDb.collection = (name) => ({
      where: (cond) => ({
        get: async () => {
          if (cond.transactionId) return { data: [] }; // 无重复
          if (cond.outTradeNo === 'EZ_NORMAL') return {
            data: [{ outTradeNo: 'EZ_NORMAL', userId: 'u_normal', planId: 'TEAM_MONTHLY', priceCents: 1990, status: 'PENDING' }]
          };
          if (cond.planId === 'TEAM_MONTHLY') return { data: [ACTIVE_PLAN] };
          if (cond.userId === 'u_normal') return { data: [] }; // 无现有订阅
          return { data: [] };
        }
      }),
      add: async () => ({ _id: 'x' })
    });

    const result = await OrderService.handlePaymentCallback(
      { resource: { _transaction: { trade_state: 'SUCCESS', out_trade_no: 'EZ_NORMAL', transaction_id: 'TX_NORMAL', amount: { total: 1990 }, success_time: '2024-01-01T12:00:00+08:00' } } },
      {},
      ''
    );

    assert.strictEqual(result.code, 'SUCCESS', '应返回 { code: "SUCCESS" }');
    const hasOrderUpdate = transactionOps.some(op => op.op === 'updateOne' && op.name === 'sub_orders');
    const hasSubUpsert   = transactionOps.some(op => op.op === 'updateOne' && op.name === 'sub_subscriptions');
    const hasBillingEvt  = transactionOps.some(op => op.op === 'insertMany' && op.name === 'sub_billing_events');
    assert.ok(hasOrderUpdate,  '事务中应更新 sub_orders');
    assert.ok(hasSubUpsert,    '事务中应写 sub_subscriptions');
    assert.ok(hasBillingEvt,   '事务中应写 sub_billing_events');
    mockDb.collection = savedGet;
    console.log('  ✅ 测试7: 正常支付回调 → 事务写三表');
  }

  // 测试 8: createOrder AI_PACK 套餐（不传 userId，模拟前端实际调用）
  {
    insertedOrders.length = 0;
    const result = await OrderService.createOrder({
      openid: 'o_ai', planId: 'AI_ANALYSIS_PACK_5', priceCents: 100
    });
    assert.strictEqual(result.success, true, '应返回 success: true');
    assert.ok(result.outTradeNo, '应返回 outTradeNo');
    assert.deepStrictEqual(result.payment, MOCK_PAYMENT, '应返回 payment 参数');
    assert.strictEqual(result.plan.planId, 'AI_ANALYSIS_PACK_5', '应返回 AI_PACK 套餐信息');
    assert.ok(insertedOrders.length > 0, '应有订单落库');
    assert.strictEqual(insertedOrders[0].userId, 'o_ai', '落库的订单 userId 应等于 openid');
    console.log('  ✅ 测试8: AI_PACK 下单 → 返回 outTradeNo + payment');
  }

  // 测试 9: handlePaymentCallback AI_PACK → bonus_ai_points +10，写 ai_credits_added 事件
  {
    transactionOps.length = 0;

    const savedGet = mockDb.collection;
    mockDb.collection = (name) => ({
      where: (cond) => ({
        get: async () => {
          if (cond.transactionId) return { data: [] };
          if (cond.outTradeNo === 'EZ_AI_PACK') return {
            data: [{ outTradeNo: 'EZ_AI_PACK', userId: 'u_ai', planId: 'AI_ANALYSIS_PACK_5', priceCents: 100, status: 'PENDING' }]
          };
          if (cond.planId === 'AI_ANALYSIS_PACK_5') return { data: [AI_PACK_PLAN] };
          return { data: [] };
        }
      }),
      add: async () => ({ _id: 'x' })
    });

    const result = await OrderService.handlePaymentCallback(
      { resource: { _transaction: { trade_state: 'SUCCESS', out_trade_no: 'EZ_AI_PACK', transaction_id: 'TX_AI', amount: { total: 100 }, success_time: '2024-01-01T12:00:00+08:00' } } },
      {},
      ''
    );

    assert.strictEqual(result.code, 'SUCCESS', '应返回 { code: "SUCCESS" }');

    const hasOrderUpdate = transactionOps.some(op => op.op === 'updateOne' && op.name === 'sub_orders');
    const hasUserUpdate  = transactionOps.some(op => {
      return op.op === 'updateOne' && op.name === 'users' &&
             op.update && op.update.$inc && op.update.$inc.bonus_ai_points === 5;
    });
    const hasBillingEvt  = transactionOps.some(op => {
      return op.op === 'insertMany' && op.name === 'sub_billing_events' &&
             op.doc && op.doc.eventType === BILLING_TYPES.AI_CREDITS_ADDED;
    });
    assert.ok(hasOrderUpdate, '应更新 sub_orders 为 PAID');
    assert.ok(hasUserUpdate,  '应对 users.bonus_ai_points +5');
    assert.ok(hasBillingEvt,  '应写 ai_credits_added 事件');
    mockDb.collection = savedGet;
    console.log('  ✅ 测试9: AI_PACK 回调 → bonus_ai_points +5，写 ai_credits_added 事件');
  }

  // 测试 10: handlePaymentCallback 正常支付 → users 集合写入 end_date（不是 subscription_end_date）
  {
    transactionOps.length = 0;

    const savedGet = mockDb.collection;
    mockDb.collection = (name) => ({
      where: (cond) => ({
        get: async () => {
          if (cond.transactionId) return { data: [] };
          if (cond.outTradeNo === 'EZ_FIELD_CHECK') return {
            data: [{ outTradeNo: 'EZ_FIELD_CHECK', userId: 'u_field', planId: 'TEAM_MONTHLY', priceCents: 1990, status: 'PENDING' }]
          };
          if (cond.planId === 'TEAM_MONTHLY') return { data: [ACTIVE_PLAN] };
          if (cond.userId === 'u_field') return { data: [] };
          return { data: [] };
        }
      }),
      add: async () => ({ _id: 'x' })
    });

    await OrderService.handlePaymentCallback(
      { resource: { _transaction: { trade_state: 'SUCCESS', out_trade_no: 'EZ_FIELD_CHECK', transaction_id: 'TX_FIELD', amount: { total: 1990 }, success_time: '2024-01-01T12:00:00+08:00' } } },
      {},
      ''
    );

    // 找到 users 集合的 updateOne 操作
    const usersUpdate = transactionOps.find(op => op.op === 'updateOne' && op.name === 'users');
    assert.ok(usersUpdate, '事务中应有 users 集合 updateOne 操作');

    // 验证写入的是 end_date，不是 subscription_end_date
    const setFields = usersUpdate.update && usersUpdate.update.$set;
    assert.ok(setFields, '应有 $set 字段');
    assert.ok('end_date' in setFields, `users $set 必须包含 end_date，实际字段：${JSON.stringify(Object.keys(setFields))}`);
    assert.ok(!('subscription_end_date' in setFields), `users $set 不应包含 subscription_end_date`);

    mockDb.collection = savedGet;
    console.log('  ✅ 测试10: users 集合写入 end_date（不是 subscription_end_date）');
  }

  // 测试 11: TRIAL 用户购买 TEAM → fromLevel 应为 TRIAL（不是 BASIC）
  {
    transactionOps.length = 0;

    const savedGet = mockDb.collection;
    mockDb.collection = (name) => ({
      where: (cond) => ({
        get: async () => {
          if (cond.transactionId) return { data: [] };                          // 无重复回调
          if (cond.outTradeNo === 'EZ_TRIAL_BUY') return {
            data: [{ outTradeNo: 'EZ_TRIAL_BUY', userId: 'u_trial', planId: 'TEAM_MONTHLY', priceCents: 1990, status: 'PENDING' }]
          };
          if (cond.planId === 'TEAM_MONTHLY') return { data: [ACTIVE_PLAN] };
          if (cond.userId === 'u_trial')      return { data: [] };              // ← sub_subscriptions 无记录（TRIAL 用户）
          return { data: [] };
        }
      }),
      add: async () => ({ _id: 'x' })
    });

    // mock mongoDb.collection 的 findOne（供新增的 users 查询使用）
    const savedMongoCollection = mockMongoDb.collection;
    mockMongoDb.collection = (name) => {
      if (name === 'users') {
        return {
          findOne: async (filter, opts) => {
            // 返回 TRIAL 用户
            return { _openid: 'u_trial', account_level: 'TRIAL', end_date: '2026-05-10' };
          },
          updateOne: async (filter, update, opts) => {
            transactionOps.push({ op: 'updateOne', name, filter, update });
          }
        };
      }
      return savedMongoCollection(name);
    };

    await OrderService.handlePaymentCallback(
      { resource: { _transaction: { trade_state: 'SUCCESS', out_trade_no: 'EZ_TRIAL_BUY', transaction_id: 'TX_TRIAL', amount: { total: 1990 }, success_time: '2024-01-01T12:00:00+08:00' } } },
      {},
      ''
    );

    // 找到 LEVEL_CHANGED 计费事件
    const levelChangedEvent = transactionOps.find(op =>
      op.op === 'insertMany' && op.name === 'sub_billing_events' &&
      op.doc && op.doc.eventType === BILLING_TYPES.LEVEL_CHANGED
    );
    assert.ok(levelChangedEvent, '应有 LEVEL_CHANGED 计费事件');
    assert.strictEqual(levelChangedEvent.doc.fromLevel, 'TRIAL',
      `fromLevel 应为 TRIAL，实际：${levelChangedEvent.doc.fromLevel}`);

    mockDb.collection = savedGet;
    mockMongoDb.collection = savedMongoCollection;
    console.log('  ✅ 测试11: TRIAL 用户购买 TEAM → LEVEL_CHANGED 事件 fromLevel=TRIAL');
  }

  console.log('✅ services/OrderService.js 所有测试通过');
}

runTests().catch(err => {
  console.error('测试失败:', err.message, err.stack);
  process.exit(1);
});
