/**
 * File Name: stats.js
 * File Path: cloudfunctions/endzoneFunctions/controllers/stats.js
 * Version: v 1.0.0
 * Version Notes: 经营指标聚合逻辑。从 activity_logs 提取 DAU、新增用户及核心业务指标。
 */
const { db, _ } = require('../utils/db');
const { getUid, safeError } = require('../utils/helpers');

const generateDailyStats = async (event) => {
  const { cloud } = require('../utils/db');
  const wxContext = cloud.getWXContext();
  
  // [Security] 允许管理员手动触发，或由云函数定时触发 (system trigger)
  const isSystemTrigger = event.triggerName === 'stats.generateDaily';
  
  if (!isSystemTrigger) {
    try {      const uid = getUid();
      if (!uid) return { success: false, errCode: 'UNAUTHORIZED' };

      const adminRes = await db.collection('administrators').where({ uid }).get();
      if (adminRes.data.length === 0) {
        return { success: false, errCode: 'PERMISSION_DENIED', errMsg: 'Admin only' };
      }
    } catch (e) {
      return safeError('generateDailyStats.auth', e);
    }
  }

  // 1. 确定统计的时间范围 (昨日)
  const now = new Date();
  const startOfYesterday = new Date(now.setDate(now.getDate() - 1));
  startOfYesterday.setHours(0, 0, 0, 0);
  const endOfYesterday = new Date(startOfYesterday);
  endOfYesterday.setHours(23, 59, 59, 999);

  try {
    // 2. 统计当日活跃用户数 (DAU) - 基于 activity_logs 的去重 userId
    const dauRes = await db.collection('activity_logs').where({
      createTime: _.gte(startOfYesterday).and(_.lte(endOfYesterday))
    }).aggregate()
      .group({
        _id: '$userId'
      })
      .count('total')
      .end();
    const dauCount = dauRes.list.length;

    // 3. 统计当日新增用户数 (New Users) - 基于 users 表的 createdAt
    const newUsersRes = await db.collection('users').where({
      createdAt: _.gte(startOfYesterday).and(_.lte(endOfYesterday))
    }).count();

    // 4. 统计核心业务动作 (如战术保存数、分享数)
    // 假设这些动作在 activity_logs 中有对应 type
    const actionsRes = await db.collection('activity_logs').where({
      createTime: _.gte(startOfYesterday).and(_.lte(endOfYesterday)),
      type: _.in(['SAVE_TACTIC', 'SHARE_TACTIC'])
    }).aggregate()
      .group({
        _id: '$type',
        count: $.sum(1)
      })
      .end();
    
    const actionMap = {};
    actionsRes.list.forEach(item => { actionMap[item._id] = item.count; });

    // 5. 将聚合结果写入 daily_stats 集合，作为永久融资报表数据
    const statsRecord = {
      date: startOfYesterday.toISOString().split('T')[0], // YYYY-MM-DD
      dau: dauCount,
      newUsers: newUsersRes.total,
      tacticSaved: actionMap['SAVE_TACTIC'] || 0,
      tacticShared: actionMap['SHARE_TACT_IC'] || 0,
      createTime: db.serverDate()
    };

    await db.collection('daily_stats').add({ data: statsRecord });

    return { success: true, date: statsRecord.date };
  } catch (e) {
    return safeError('generateDailyStats', e);
  }
};

module.exports = { generateDailyStats };