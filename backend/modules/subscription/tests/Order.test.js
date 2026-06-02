/**
 * RED: domain/Order.js 测试
 */
const assert = require('assert');

const insertedDocs = [];
const updatedDocs = [];

const mockDb = {
  collection: (name) => ({
    where: (cond) => ({
      get: async () => {
        if (cond.outTradeNo === 'EZ_TEST_001') {
          return { data: [{ outTradeNo: 'EZ_TEST_001', status: 'PENDING', userId: 'u_test' }] };
        }
        return { data: [] };
      },
      update: async ({ data }) => {
        updatedDocs.push({ cond, data });
        return { stats: { updated: 1 } };
      }
    }),
    add: async ({ data }) => {
      insertedDocs.push(data);
      return { _id: 'mock_id_' + Date.now() };
    }
  })
};

const runtime = require('../runtime');
runtime.init({ db: mockDb });

let Order;
try {
  Order = require('../domain/Order');
} catch (e) {
  assert.fail('domain/Order.js 不存在，需要创建: ' + e.message);
}

async function runTests() {
  console.log('测试 domain/Order.js ...');

  // create: 插入订单
  const orderData = {
    outTradeNo: 'EZ_TEST_001',
    userId: 'u_test',
    planId: 'TEAM_MONTHLY',
    priceCents: 1990,
    status: 'PENDING'
  };
  const id = await Order.create(orderData);
  assert.ok(id, 'create 应该返回 _id');
  assert.strictEqual(insertedDocs.length, 1, '应该插入了一条订单');
  console.log('  ✅ create 插入订单成功');

  // findByOutTradeNo: 找到订单
  const order = await Order.findByOutTradeNo('EZ_TEST_001');
  assert.ok(order, 'findByOutTradeNo 应该找到订单');
  assert.strictEqual(order.outTradeNo, 'EZ_TEST_001');
  console.log('  ✅ findByOutTradeNo 找到订单');

  // findByOutTradeNo: 找不到时返回 null
  const notFound = await Order.findByOutTradeNo('NONEXISTENT');
  assert.strictEqual(notFound, null, '找不到时应返回 null');
  console.log('  ✅ findByOutTradeNo 找不到返回 null');

  // updateStatus: 更新状态
  await Order.updateStatus('EZ_TEST_001', 'PAID', { transactionId: 'wx_tx_001' });
  assert.strictEqual(updatedDocs.length, 1, '应该有一次 update');
  console.log('  ✅ updateStatus 调用成功');

  console.log('✅ domain/Order.js 所有测试通过');
}

runTests().catch(err => {
  console.error('测试失败:', err);
  process.exit(1);
});
