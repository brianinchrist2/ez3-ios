/**
 * sub_billing_events 集合数据访问对象（只追加，禁止修改/删除）
 */
const runtime = require('../runtime');

const COLLECTION = 'sub_billing_events';

const BillingEvent = {
  /**
   * 追加一条计费事件（append-only）
   * @param {Object} data - { userId, eventType, planId, priceCents, outTradeNo, ... }
   * @returns {Promise<string>} _id
   */
  async append(data) {
    const doc = {
      ...data,
      createdAt: new Date()
    };
    const res = await runtime.db.collection(COLLECTION).add({ data: doc });
    return res._id;
  }
};

module.exports = BillingEvent;
