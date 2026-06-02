/**
 * File Name: UserModel.js
 * File Path: cloudfunctions/endzoneFunctions/models/UserModel.js
 * Version: v 1.0.0
 * Description: Data Access Object (DAO) for Users.
 * Encapsulates direct database operations, separating data access from business logic.
 */
const { db, _ } = require('../utils/db');

const COLLECTION = 'users';

class UserModel {

  /**
   * Get user by OpenID.
   * @param {string} openId
   * @returns {Promise<Object|null>}
   */
  static async getByOpenId(openId) {
    try {
      const res = await db.collection(COLLECTION).where({ _openid: openId }).get();
      if (res.data.length > 0) return res.data[0];

      // Fallback: check identities.weixin
      const res2 = await db.collection(COLLECTION).where({ 'identities.weixin': openId }).get();
      return res2.data.length > 0 ? res2.data[0] : null;
    } catch (e) {
      console.error('[UserModel.getByOpenId] Error:', e);
      return null;
    }
  }

  /**
   * Get user by UID.
   * @param {string} uid
   * @returns {Promise<Object|null>}
   */
  static async getByUid(uid) {
    try {
      const res = await db.collection(COLLECTION).where({ uid }).get();
      return res.data.length > 0 ? res.data[0] : null;
    } catch (e) {
      console.error('[UserModel.getByUid] Error:', e);
      return null;
    }
  }

  /**
   * Update user profile.
   * @param {string} uid
   * @param {Object} profileData
   */
  static async updateProfile(uid, profileData) {
    await db.collection(COLLECTION).where({ uid }).update({
      data: {
        profile: profileData,
        updateTime: db.serverDate()
      }
    });
  }

  /**
   * Increment a stat field.
   * @param {string} uid
   * @param {string} statField - e.g., 'stats.loginCount'
   * @param {number} amount
   */
  static async incrementStat(uid, statField, amount = 1) {
    const updateData = {};
    updateData[statField] = _.inc(amount);
    await db.collection(COLLECTION).where({ uid }).update({ data: updateData });
  }

  /**
   * Search users by nickname.
   * @param {string} query
   * @param {number} limit
   * @returns {Promise<Array>}
   */
  static async searchByNickname(query, limit = 10) {
    const res = await db.collection(COLLECTION)
      .where({
        'profile.nickName': db.RegExp({
          regexp: query,
          options: 'i'
        })
      })
      .limit(limit)
      .field({
        uid: true,
        'profile.nickName': true,
        'profile.avatarUrl': true
      })
      .get();
    return res.data;
  }

  /**
   * Create a new user.
   * @param {Object} userData
   * @returns {Promise<string>} User UID
   */
  static async create(userData) {
    const payload = {
      ...userData,
      createTime: db.serverDate(),
      updateTime: db.serverDate()
    };
    const res = await db.collection(COLLECTION).add({ data: payload });
    return res._id;
  }
}

module.exports = UserModel;
