/**
 * 判断用户是否因订阅过期而被锁定
 *
 * 规则：
 * - account_level === 'BASIC' && end_date != null && end_date <= utc8Today
 * - 首次注册（end_date = null）：不锁
 * - 付费用户（非 BASIC）：不锁（降级后端处理）
 *
 * @param {Object} user - 用户文档
 * @param {string} user.account_level
 * @param {string|null} user.end_date - 'YYYY-MM-DD' 格式或 null
 * @returns {boolean}
 */
const isUserLocked = (user) => {
  if (!user) return false;
  if (user.account_level !== 'BASIC') return false;
  if (user.end_date == null) return false;

  const utc8Today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  return String(user.end_date) <= utc8Today;
};

module.exports = isUserLocked;
