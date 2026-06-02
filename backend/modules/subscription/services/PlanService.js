/**
 * 套餐服务
 */
const Plan = require('../domain/Plan');

/**
 * 获取所有有效套餐列表
 * @returns {Promise<Array>}
 */
const listActivePlans = async () => {
  try {
    const plans = await Plan.findActive();
    return { success: true, data: plans };
  } catch (e) {
    return { success: false, errMsg: e.message };
  }
};

module.exports = { listActivePlans };
