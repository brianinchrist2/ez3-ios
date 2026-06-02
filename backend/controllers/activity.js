/**
 * File Name: activity.js
 * File Path: cloudfunctions/endzoneFunctions/controllers/activity.js
 * Version: v 2.0.0
 * Version Notes: 
 * 1. [Feature] 实现批量行为记录 (logActivityBatch)，支持融资数据汇总。
 */
const { db, _ } = require('../utils/db');
const { getUid } = require('../utils/helpers');

const logActivityBatch = async (event) => {
  const { logs = [] } = event;
  if (logs.length === 0) return { success: true };

  try {
    const uid = getUid();
    const serverTime = db.serverDate();
    const preparedLogs = logs.map(l => ({ userId: uid, type: l.type, metadata: l.metadata, createTime: serverTime }));

    // 1. 批量插入流水
    await db.collection('activity_logs').add({ data: preparedLogs });

    // 2. 更新用户原子统计
    let totalDuration = 0, tacticOpens = 0;
    logs.forEach(l => {
      if (l.type === 'SESSION_END') totalDuration += (l.metadata.duration || 0);
      if (l.type === 'OPEN_TACTIC') tacticOpens += 1;
    });

    const updateData = {};
    if (totalDuration > 0) updateData['stats.totalDuration'] = _.inc(totalDuration);
    if (tacticOpens > 0) updateData['stats.tacticOpenCount'] = _.inc(tacticOpens);
    updateData['lastActiveTime'] = serverTime;

    if (Object.keys(updateData).length > 0) {
      await db.collection('users').where({ uid }).update({ data: updateData });
    }
    return { success: true, count: logs.length };
  } catch (e) { return { success: false, errMsg: e.message }; }
};

module.exports = { logActivityBatch };