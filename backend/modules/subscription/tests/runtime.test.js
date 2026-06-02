/**
 * RED: runtime.js 测试
 * 验证 runtime 单例的初始化和 getter
 */
const assert = require('assert');

let runtime;
try {
  runtime = require('../runtime');
} catch (e) {
  assert.fail('runtime.js 不存在，需要创建');
}

console.log('测试 runtime.js ...');

// 未初始化时 db 应该为 null
assert.strictEqual(runtime.db, null, '未初始化时 db 应该为 null');

// 初始化后可以获取 db
const mockDb = { collection: () => {} };
runtime.init({ db: mockDb });
assert.strictEqual(runtime.db, mockDb, '初始化后 db 应该是传入的实例');

// 重复 init 应该覆盖
const mockDb2 = { collection: () => {}, name: 'second' };
runtime.init({ db: mockDb2 });
assert.strictEqual(runtime.db, mockDb2, '重复 init 应该覆盖 db');

console.log('✅ runtime.js 所有测试通过');
