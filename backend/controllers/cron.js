/**
 * File Name: cron.js
 * File Path: cloudfunctions/endzoneFunctions/controllers/cron.js
 * Description: 定时任务控制器，处理系统级别的定期清理和维护任务。
 */

const { cloud, db, _ } = require('../utils/db');
const { safeError } = require('../utils/helpers');

/**
 * 降级过期TRIAL用户到BASIC（批量处理）
 * 定时触发：每天 00:30 UTC+8 执行
 */
const downgradeExpiredTrials = async () => {
  try {
    const utc8Today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
    
    const result = await db.collection('users').where({
      account_level: 'TRIAL',
      end_date: { $lt: utc8Today }
    }).update({
      data: {
        account_level: 'BASIC',
        updateTime: db.serverDate()
      }
    });
    
    console.log(`[Cron] Downgraded ${result.stats.updated} expired TRIAL users`);
    return { success: true, downgradedCount: result.stats.updated };
  } catch (e) {
    console.error('[Cron] Failed to downgrade expired trials:', e);
    return { success: false, error: e.message };
  }
};

/**
 * 健康检查端点（用于定时触发测试）
 */
const healthCheck = async () => {
  return { success: true, timestamp: new Date().toISOString() };
};

module.exports = {
  downgradeExpiredTrials,
  healthCheck
};