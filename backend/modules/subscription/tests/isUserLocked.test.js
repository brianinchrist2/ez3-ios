/**
 * RED: isUserLocked.js 测试（5 个场景必须全覆盖）
 *
 * isUserLocked(user) = (account_level === 'BASIC') && (end_date != null) && (end_date < utc8Today)
 */
const assert = require('assert');

let isUserLocked;
try {
  isUserLocked = require('../utils/isUserLocked');
} catch (e) {
  assert.fail('isUserLocked.js 不存在，需要创建');
}

// 构造 UTC+8 日期字符串的辅助函数
const utc8Today = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
const daysOffset = (n) => {
  const d = new Date(Date.now() + 8 * 3600 * 1000 + n * 86400 * 1000);
  return d.toISOString().slice(0, 10);
};

console.log('测试 isUserLocked.js（5 个场景）...');

// 场景 1：刚注册用户，end_date 为 null → false
{
  const user = { account_level: 'BASIC', end_date: null };
  assert.strictEqual(isUserLocked(user), false, '场景1: 刚注册，end_date null → false');
  console.log('  ✅ 场景1: 刚注册，end_date null → false');
}

// 场景 2：TEAM 付费期内 → false
{
  const user = { account_level: 'TEAM', end_date: daysOffset(10) };
  assert.strictEqual(isUserLocked(user), false, '场景2: TEAM 付费期内 → false');
  console.log('  ✅ 场景2: TEAM 付费期内 → false');
}

// 场景 3：BASIC + end_date 为 null（正常免费用户）→ false
{
  const user = { account_level: 'BASIC', end_date: null };
  assert.strictEqual(isUserLocked(user), false, '场景3: BASIC + end_date null → false');
  console.log('  ✅ 场景3: BASIC + end_date null（正常免费）→ false');
}

// 场景 4：BASIC + end_date 已过期 → true
{
  const user = { account_level: 'BASIC', end_date: daysOffset(-5) };
  assert.strictEqual(isUserLocked(user), true, '场景4: BASIC + end_date 过期 → true');
  console.log('  ✅ 场景4: BASIC + end_date 已过期 → true');
}

// 场景 5：BASIC + end_date 今日 → true（今日已过期，严格小于）
{
  const today = utc8Today();
  const user = { account_level: 'BASIC', end_date: today };
  assert.strictEqual(isUserLocked(user), true, '场景5: BASIC + end_date 今日 → true');
  console.log('  ✅ 场景5: BASIC + end_date 今日 → true（严格过期）');
}

console.log('✅ isUserLocked.js 所有 5 个场景通过');
