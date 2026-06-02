
/**
 * 委托代扣回调测试
 */
const assert = require('assert');

// 1. Mock DB
const mockDb = {
  command: { lt: (v) => ({ $lt: v }), gt: (v) => ({ $gt: v }) },
  collection: (name) => ({
    where: (cond) => ({
      get: async () => {
        if (name === 'sub_orders' && cond.outContractCode === 'CTR123') {
          return { data: [{ outTradeNo: 'EZ123', userId: 'user123', planId: 'TEAM_MONTHLY', status: 'SIGNING' }] };
        }
        return { data: [] };
      }
    })
  })
};

const transactionOps = [];
const mockMongoClient = {
  startSession: () => ({
    withTransaction: async (fn) => { await fn(); },
    endSession: () => {}
  })
};
const mockMongoDb = {
  collection: (name) => ({
    updateOne: async (filter, update) => transactionOps.push({ op: 'updateOne', name, filter, update }),
    insertOne: async (doc) => transactionOps.push({ op: 'insertOne', name, doc })
  })
};

// 2. Mock WeChat API
const wechatApiMock = {
  verifyV3CallbackSignature: () => true,
  decryptV3Resource: (resource) => resource._transaction
};

// Injection
require.cache[require.resolve('../../../utils/db')] = {
  exports: { mongoDb: mockMongoDb, mongoClient: mockMongoClient, db: mockDb }
};
require.cache[require.resolve('../../../utils/wechat-api')] = {
  exports: wechatApiMock
};

const OrderService = require('../services/OrderService');
const runtime = require('../runtime');
runtime.init({ db: mockDb });

async function runTests() {
  console.log('测试 OrderService.handleEntrustSigningCallback ...');

  try {
    const mockBody = {
      resource: {
        _transaction: {
          mchid: 'mch123',
          contract_id: 'WX_CTR_123',
          out_contract_code: 'CTR123',
          plan_id: 'p101',
          contract_status: 'ADD', // 已签约
          sign_time: '2026-05-02T10:00:00+08:00',
          openid: 'oi123'
        }
      }
    };
    const mockHeaders = { 'wechatpay-signature': 'valid' };

    assert.strictEqual(typeof OrderService.handleEntrustSigningCallback, 'function', '应导出 handleEntrustSigningCallback');

    const res = await OrderService.handleEntrustSigningCallback(mockBody, mockHeaders);

    assert.strictEqual(res.code, 'SUCCESS');
    
    // 检查是否更新了 orders 状态为 'SIGNED'
    const orderUpdate = transactionOps.find(op => op.name === 'sub_orders');
    assert.ok(orderUpdate, '应更新 sub_orders');
    assert.strictEqual(orderUpdate.update.$set.status, 'SIGNED');

    // 检查是否在 sub_subscriptions 记录了 contract_id
    const subUpdate = transactionOps.find(op => op.name === 'sub_subscriptions');
    assert.ok(subUpdate, '应更新 sub_subscriptions');
    assert.strictEqual(subUpdate.update.$set.contractId, 'WX_CTR_123');

    console.log('  ✅ 测试1: 正常处理签约成功回调');

  } catch (e) {
    console.error('  ❌ 测试失败:', e.message);
    process.exit(1);
  }

  console.log('✅ 所有委托代扣回调测试通过');
}

runTests();
