/**
 * RED: domain/BillingEvent.js 测试
 * BillingEvent 是只追加集合
 */
const assert = require('assert');

const appendedEvents = [];

const mockDb = {
  collection: () => ({
    add: async ({ data }) => {
      appendedEvents.push(data);
      return { _id: 'be_' + Date.now() };
    }
  })
};

const runtime = require('../runtime');
runtime.init({ db: mockDb });

let BillingEvent;
try {
  BillingEvent = require('../domain/BillingEvent');
} catch (e) {
  assert.fail('domain/BillingEvent.js 不存在: ' + e.message);
}

async function runTests() {
  console.log('测试 domain/BillingEvent.js ...');

  // append: 追加事件
  await BillingEvent.append({
    userId: 'u_001',
    eventType: 'PAYMENT_SUCCESS',
    planId: 'TEAM_MONTHLY',
    priceCents: 1990,
    outTradeNo: 'EZ_TEST_001'
  });

  assert.strictEqual(appendedEvents.length, 1, '应该追加了一条事件');
  const event = appendedEvents[0];
  assert.strictEqual(event.userId, 'u_001');
  assert.strictEqual(event.eventType, 'PAYMENT_SUCCESS');
  assert.ok(event.createdAt instanceof Date, 'createdAt 应该是 Date 对象');
  console.log('  ✅ append 追加事件成功，包含 createdAt');

  console.log('✅ domain/BillingEvent.js 所有测试通过');
}

runTests().catch(err => {
  console.error('测试失败:', err);
  process.exit(1);
});
