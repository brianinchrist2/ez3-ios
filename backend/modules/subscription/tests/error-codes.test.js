/**
 * RED: error-codes.js 测试
 * 验证所有 SUB_* 错误码存在且为字符串
 */
const assert = require('assert');

let ERROR_CODES;
try {
  ERROR_CODES = require('../config/error-codes');
} catch (e) {
  assert.fail('error-codes.js 不存在，需要创建');
}

const REQUIRED_CODES = [
  'SUB_PLAN_NOT_FOUND',
  'SUB_PLAN_INACTIVE',
  'SUB_ORDER_NOT_FOUND',
  'SUB_ORDER_AMOUNT_MISMATCH',
  'SUB_DOWNGRADE_NOT_ALLOWED',
  'SUB_ACCOUNT_LOCKED',
  'SUB_REFUND_NOT_ALLOWED',
  'SUB_PAYMENT_FAILED',
  'SUB_PAYMENT_DISABLED'
];

console.log('测试 error-codes.js ...');

REQUIRED_CODES.forEach(code => {
  assert.ok(ERROR_CODES[code], `缺少错误码: ${code}`);
  assert.strictEqual(typeof ERROR_CODES[code], 'string', `错误码 ${code} 必须是字符串`);
  assert.strictEqual(ERROR_CODES[code], code, `错误码 ${code} 的值必须等于键名`);
});

console.log('✅ error-codes.js 所有测试通过');
