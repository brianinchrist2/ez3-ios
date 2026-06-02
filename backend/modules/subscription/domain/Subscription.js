/**
 * sub_subscriptions 集合数据访问对象
 */
const runtime = require('../runtime');

const COLLECTION = 'sub_subscriptions';

const Subscription = {
  /**
   * 按 userId 查找订阅记录
   * @param {string} userId
   * @returns {Promise<Object|null>}
   */
  async findByUserId(userId) {
    const res = await runtime.db
      .collection(COLLECTION)
      .where({ userId })
      .get();
    return res.data.length > 0 ? res.data[0] : null;
  },

  /**
   * 创建或更新用户订阅（upsert 语义）
   * @param {string} userId
   * @param {Object} data - { level, endDate, planId, ... }
   */
  async upsert(userId, data) {
    // ... (unchanged)
  },

  /**
   * 查找即将到期且开启自动续费的订阅
   * @param {number} hoursBefore - 到期前多少小时触发扣款（默认 24）
   * @returns {Promise<Array>}
   */
  async findNeedRenewal(hoursBefore = 24) {
    const cutoff = new Date(Date.now() + hoursBefore * 3600 * 1000);
    const cutoffStr = cutoff.toISOString().slice(0, 10);
    
    const res = await runtime.db
      .collection(COLLECTION)
      .where({
        autoRenew: true,
        contractId: runtime.db.command.gt(''), // 必须有 contractId
        endDate: runtime.db.command.lt(cutoffStr)
      })
      .get();
    return res.data || [];
  }
};

module.exports = Subscription;
