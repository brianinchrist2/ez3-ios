/**
 * sub_plans 集合数据访问对象
 */
const { db } = require('../../../utils/db');

const COLLECTION = 'sub_plans';

const Plan = {
  /**
   * 获取所有有效套餐（active=true），按 sort 升序
   * @returns {Promise<Array>}
   */
  async findActive() {
    const res = await db
      .collection(COLLECTION)
      .where({ active: true })
      .orderBy('sort', 'asc')
      .get();
    return res.data;
  },

  /**
   * 按 planId 查找套餐
   * @param {string} planId
   * @returns {Promise<Object|null>}
   */
  async findByPlanId(planId) {
    const res = await db
      .collection(COLLECTION)
      .where({ planId })
      .get();
    return res.data.length > 0 ? res.data[0] : null;
  }
};

module.exports = Plan;
