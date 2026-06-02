/**
 * RED: manifest.js 测试
 * 验证模块声明结构
 */
const assert = require('assert');

let manifest;
try {
  manifest = require('../manifest');
} catch (e) {
  assert.fail('manifest.js 不存在，需要创建');
}

console.log('测试 manifest.js ...');

assert.ok(manifest.actions && typeof manifest.actions === 'object', 'actions 必须存在');
assert.ok(Array.isArray(manifest.webhookRoutes), 'webhookRoutes 必须是数组');
assert.ok(Array.isArray(manifest.publicActions), 'publicActions 必须是数组');

// 核心 actions 必须声明
const REQUIRED_ACTIONS = ['listPlans', 'createOrder', 'paymentCallback', 'getUserSubscription'];
REQUIRED_ACTIONS.forEach(action => {
  assert.ok(manifest.actions[action], `actions 缺少: ${action}`);
});

// publicActions 必须包含 listPlans（不需要登录）
assert.ok(manifest.publicActions.includes('listPlans'), 'listPlans 必须是 publicAction');

// webhookRoutes 格式校验
manifest.webhookRoutes.forEach(route => {
  assert.ok(route.method, 'webhookRoute 必须有 method');
  assert.ok(route.path, 'webhookRoute 必须有 path');
  assert.ok(route.handler, 'webhookRoute 必须有 handler');
});

console.log('✅ manifest.js 所有测试通过');
