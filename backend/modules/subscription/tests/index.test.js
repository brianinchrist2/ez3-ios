/**
 * RED: modules/subscription/index.js 测试
 * 验证模块入口暴露 init / register / getManifest / isUserLocked
 */
const assert = require('assert');

let subscriptionModule;
try {
  subscriptionModule = require('../index');
} catch (e) {
  assert.fail('modules/subscription/index.js 不存在: ' + e.message);
}

console.log('测试 modules/subscription/index.js ...');

assert.ok(typeof subscriptionModule.init === 'function', 'init 必须是函数');
assert.ok(typeof subscriptionModule.getManifest === 'function', 'getManifest 必须是函数');
assert.ok(typeof subscriptionModule.isUserLocked === 'function', 'isUserLocked 必须是函数');

// getManifest 返回 manifest 对象
const manifest = subscriptionModule.getManifest();
assert.ok(manifest.actions, 'manifest 必须有 actions');
assert.ok(Array.isArray(manifest.webhookRoutes), 'manifest 必须有 webhookRoutes');

// init 初始化后不报错
const mockDb = { collection: () => {} };
subscriptionModule.init({ db: mockDb });

// isUserLocked 是 isUserLocked.js 的导出
assert.strictEqual(subscriptionModule.isUserLocked({ account_level: 'BASIC', end_date: null }), false);
assert.strictEqual(subscriptionModule.isUserLocked({ account_level: 'BASIC', end_date: '2020-01-01' }), true);

console.log('✅ modules/subscription/index.js 所有测试通过');
