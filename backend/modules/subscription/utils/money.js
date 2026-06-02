/**
 * 金额工具（全程使用整数分，杜绝浮点运算）
 */

/**
 * 校验金额是否为合法正整数分
 * @param {*} cents
 * @returns {boolean}
 */
const validateCents = (cents) => {
  if (typeof cents !== 'number') return false;
  if (!Number.isInteger(cents)) return false;
  if (cents <= 0) return false;
  return true;
};

/**
 * 将分转换为元字符串（仅用于展示）
 * @param {number} cents
 * @returns {string}
 */
const centsToYuan = (cents) => {
  return (cents / 100).toFixed(2);
};

module.exports = { validateCents, centsToYuan };
