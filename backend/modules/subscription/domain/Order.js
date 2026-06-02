/**
 * sub_orders 集合数据访问对象
 */
const runtime = require('../runtime');

const COLLECTION = 'sub_orders';

const Order = {
  /**
   * 创建新订单
   * @param {Object} data
   * @returns {Promise<string>} _id
   */
  async create(data) {
    const doc = {
      ...data,
      createdAt: new Date(),
      updatedAt: new Date()
    };
    const res = await runtime.db.collection(COLLECTION).add({ data: doc });
    return res._id;
  },

  /**
   * 按外部单号查找订单
   * @param {string} outTradeNo
   * @returns {Promise<Object|null>}
   */
  async findByOutTradeNo(outTradeNo) {
    const res = await runtime.db
      .collection(COLLECTION)
      .where({ outTradeNo })
      .get();
    return res.data.length > 0 ? res.data[0] : null;
  },

  /**
   * 按 transactionId 查找订单（微信回调去重）
   * @param {string} transactionId
   * @returns {Promise<Object|null>}
   */
  async findByTransactionId(transactionId) {
    const res = await runtime.db
      .collection(COLLECTION)
      .where({ transactionId })
      .get();
    return res.data.length > 0 ? res.data[0] : null;
  },

  /**
   * 按商户协议号查找订单
   * @param {string} outContractCode
   * @returns {Promise<Object|null>}
   */
  async findByOutContractCode(outContractCode) {
    const res = await runtime.db
      .collection(COLLECTION)
      .where({ outContractCode })
      .get();
    return res.data.length > 0 ? res.data[0] : null;
  },

  /**
   * 更新订单状态及附加字段
   * @param {string} outTradeNo
   * @param {string} status
   * @param {Object} [extra] - 附加字段（如 transactionId / paidAt）
   */
  async updateStatus(outTradeNo, status, extra = {}) {
    await runtime.db
      .collection(COLLECTION)
      .where({ outTradeNo })
      .update({
        data: {
          status,
          updatedAt: new Date(),
          ...extra
        }
      });
  },

  /**
   * 查找用户超时未支付的 PENDING 订单（用于下单前清理）
   * @param {string} userId
   * @param {number} ageMs - 超过此毫秒数的订单视为过期（默认 15 分钟）
   * @returns {Promise<Array>}
   */
  async findExpiredPending(userId, ageMs = 15 * 60 * 1000) {
    const cutoff = new Date(Date.now() - ageMs);
    const res = await runtime.db
      .collection(COLLECTION)
      .where({
        userId,
        status: 'PENDING',
        createdAt: runtime.db.command.lt(cutoff)
      })
      .get();
    return res.data || [];
  }
};

module.exports = Order;
