/**
 * RED: idempotency.js 测试
 */
const assert = require('assert');

let idempotency;
try {
  idempotency = require('../utils/idempotency');
} catch (e) {
  assert.fail('idempotency.js 不存在，需要创建');
}

console.log('测试 idempotency.js ...');

// generateOutTradeNo 格式测试
const id1 = idempotency.generateOutTradeNo();
const id2 = idempotency.generateOutTradeNo();

assert.ok(typeof id1 === 'string', '返回值必须是字符串');
// 格式: EZ_${timestamp}_${rand6}
assert.ok(/^EZ_\d+_[A-Za-z0-9]{6}$/.test(id1), `格式不匹配: ${id1}`);
assert.ok(/^EZ_\d+_[A-Za-z0-9]{6}$/.test(id2), `格式不匹配: ${id2}`);

// 两次调用产生不同 ID
assert.notStrictEqual(id1, id2, '两次调用必须产生不同 ID');

// generateRefundNo 格式测试
const refund1 = idempotency.generateRefundNo();
assert.ok(/^RF_\d+_[A-Za-z0-9]{6}$/.test(refund1), `退款单号格式不匹配: ${refund1}`);

console.log('✅ idempotency.js 所有测试通过');
