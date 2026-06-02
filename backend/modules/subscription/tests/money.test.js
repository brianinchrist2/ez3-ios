/**
 * RED: money.js 测试
 * 验证金额校验工具（只允许正整数分）
 */
const assert = require('assert');

let money;
try {
  money = require('../utils/money');
} catch (e) {
  assert.fail('money.js 不存在，需要创建');
}

console.log('测试 money.js ...');

// validateCents 测试
assert.strictEqual(money.validateCents(1990), true, '1990 分应该有效');
assert.strictEqual(money.validateCents(100), true, '100 分应该有效');
assert.strictEqual(money.validateCents(1), true, '1 分应该有效');
assert.strictEqual(money.validateCents(19.9), false, '19.9 不允许小数');
assert.strictEqual(money.validateCents(-1), false, '-1 不允许负数');
assert.strictEqual(money.validateCents(0), false, '0 不允许');
assert.strictEqual(money.validateCents('1990'), false, '字符串不允许');
assert.strictEqual(money.validateCents(null), false, 'null 不允许');
assert.strictEqual(money.validateCents(undefined), false, 'undefined 不允许');
assert.strictEqual(money.validateCents(1.0), true, '1.0 是整数应该有效');

// centsToYuan 测试（辅助展示用）
assert.strictEqual(money.centsToYuan(1990), '19.90', '1990 分 = 19.90 元');
assert.strictEqual(money.centsToYuan(100), '1.00', '100 分 = 1.00 元');

console.log('✅ money.js 所有测试通过');
