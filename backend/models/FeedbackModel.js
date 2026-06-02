/**
 * File Name: FeedbackModel.js
 * File Path: cloudfunctions/endzoneFunctions/models/FeedbackModel.js
 * Version: v 1.0.0
 * Description: Data Access Object (DAO) for Feedbacks.
 * Encapsulates direct database operations, separating data access from business logic.
 */
const { db, _ } = require('../utils/db');

const COLLECTION = 'feedbacks';

class FeedbackModel {

  /**
   * Create a new feedback entry.
   * @param {Object} feedbackData
   * @returns {Promise<string>} Feedback _id
   */
  static async create(feedbackData) {
    const payload = {
      ...feedbackData,
      status: feedbackData.status || 'PENDING',
      createTime: db.serverDate(),
      updateTime: db.serverDate()
    };
    const res = await db.collection(COLLECTION).add({ data: payload });
    return res._id;
  }

  /**
   * Get feedback by ID.
   * @param {string} id
   * @returns {Promise<Object|null>}
   */
  static async getById(id) {
    try {
      const res = await db.collection(COLLECTION).where({ _id: id }).get();
      return res.data.length > 0 ? res.data[0] : null;
    } catch (e) {
      console.error('[FeedbackModel.getById] Error:', e);
      return null;
    }
  }

  /**
   * Get feedback list by UID with pagination.
   * @param {string} uid
   * @param {number} limit
   * @param {number} offset
   * @returns {Promise<{data: Array, total: number}>}
   */
  static async getByUid(uid, limit = 10, offset = 0) {
    try {
      const res = await db.collection(COLLECTION)
        .where({ uid })
        .orderBy('createTime', 'desc')
        .skip(offset)
        .limit(limit)
        .get();

      const countRes = await db.collection(COLLECTION)
        .where({ uid })
        .count();

      return {
        data: res.data,
        total: countRes.total
      };
    } catch (e) {
      console.error('[FeedbackModel.getByUid] Error:', e);
      return { data: [], total: 0 };
    }
  }

  /**
   * Get pending feedback list (for admin).
   * @param {number} limit
   * @param {number} offset
   * @returns {Promise<{data: Array, total: number}>}
   */
  static async getPendingList(limit = 20, offset = 0) {
    try {
      const res = await db.collection(COLLECTION)
        .where({ status: 'PENDING' })
        .orderBy('createTime', 'asc')
        .skip(offset)
        .limit(limit)
        .get();

      const countRes = await db.collection(COLLECTION)
        .where({ status: 'PENDING' })
        .count();

      return {
        data: res.data,
        total: countRes.total
      };
    } catch (e) {
      console.error('[FeedbackModel.getPendingList] Error:', e);
      return { data: [], total: 0 };
    }
  }

  /**
   * Update feedback status and optionally add reply.
   * @param {string} id
   * @param {Object} updateData
   */
  static async updateStatus(id, updateData) {
    await db.collection(COLLECTION).where({ _id: id }).update({
      data: {
        ...updateData,
        updateTime: db.serverDate()
      }
    });
  }
}

module.exports = FeedbackModel;
