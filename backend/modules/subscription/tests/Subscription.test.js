/**
 * RED: domain/Subscription.js 测试
 */
const assert = require('assert');

const store = {};

const mockDb = {
  collection: () => ({
    where: (cond) => ({
      get: async () => {
        const key = cond.userId;
        return { data: store[key] ? [store[key]] : [] };
      },
      update: async ({ data }) => {
        const key = cond.userId;
        if (store[key]) Object.assign(store[key], data);
        return { stats: { updated: 1 } };
      }
    }),
    add: async ({ data }) => {
      store[data.userId] = data;
      return { _id: 'sub_' + data.userId };
    }
  })
};

const runtime = require('../runtime');
runtime.init({ db: mockDb });

let Subscription;
try {
  Subscription = require('../domain/Subscription');
} catch (e) {
  assert.fail('domain/Subscription.js 不存在: ' + e.message);
}

async function runTests() {
  console.log('测试 domain/Subscription.js ...');

  // findByUserId: 不存在时返回 null
  const notFound = await Subscription.findByUserId('u_ghost');
  assert.strictEqual(notFound, null, '不存在时应返回 null');
  console.log('  ✅ findByUserId 不存在返回 null');

  // upsert: 创建新订阅
  await Subscription.upsert('u_001', {
    level: 'TEAM',
    endDate: '2026-05-24',
    planId: 'TEAM_MONTHLY'
  });
  const sub = await Subscription.findByUserId('u_001');
  assert.ok(sub, '应该能找到刚创建的订阅');
  assert.strictEqual(sub.level, 'TEAM');
  console.log('  ✅ upsert 创建订阅并可查询');

  console.log('✅ domain/Subscription.js 所有测试通过');
}

runTests().catch(err => {
  console.error('测试失败:', err);
  process.exit(1);
});
