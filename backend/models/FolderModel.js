/**
 * File Name: FolderModel.js
 * File Path: cloudfunctions/endzoneFunctions/models/FolderModel.js
 * Version: v 1.0.0
 * Description: Data Access Object (DAO) for Folders.
 * Encapsulates direct database operations, separating data access from business logic.
 */
const { db, _ } = require('../utils/db');

const COLLECTION = 'folders';

class FolderModel {

  /**
   * Get folder by ID.
   * @param {string} id
   * @returns {Promise<Object|null>}
   */
  static async getById(id) {
    try {
      const res = await db.collection(COLLECTION).doc(id).get();
      return res.data;
    } catch (e) {
      console.error('[FolderModel.getById] Error:', e);
      return null;
    }
  }

  /**
   * Get Root folder by userId.
   * @param {string} userId
   * @param {string} [openId] - Fallback for legacy data
   * @returns {Promise<Object|null>}
   */
  static async getRootByUserId(userId, openId = null) {
    try {
      // Try new userId-based root
      let res = await db.collection(COLLECTION).where({ name: 'Root', userId }).get();
      if (res.data.length > 0) return res.data[0];

      // Fallback to openId-based root (legacy)
      if (openId) {
        res = await db.collection(COLLECTION).where({ name: 'Root', _openid: openId }).get();
        if (res.data.length > 0) return res.data[0];
      }

      return null;
    } catch (e) {
      console.error('[FolderModel.getRootByUserId] Error:', e);
      return null;
    }
  }

  /**
   * Create a new folder.
   * @param {Object} data
   * @returns {Promise<string>} Folder ID
   */
  static async create(data) {
    const payload = {
      ...data,
      folders: data.folders || [],
      tactics: data.tactics || [],
      createTime: db.serverDate()
    };
    const res = await db.collection(COLLECTION).add({ data: payload });
    return res._id;
  }

  /**
   * Delete a folder.
   * @param {string} id
   */
  static async delete(id) {
    await db.collection(COLLECTION).doc(id).remove();
  }

  /**
   * Update folder name.
   * @param {string} id
   * @param {string} name
   */
  static async updateName(id, name) {
    await db.collection(COLLECTION).doc(id).update({
      data: { name }
    });
  }

  /**
   * Add a child to a folder (folder or tactic).
   * @param {string} parentId
   * @param {string} childId
   * @param {string} childType - 'folders' or 'tactics'
   */
  static async addChild(parentId, childId, childType = 'folders') {
    const updateData = {};
    updateData[childType] = _.addToSet(childId);
    await db.collection(COLLECTION).doc(parentId).update({ data: updateData });
  }

  /**
   * Remove a child from a folder.
   * @param {string} parentId
   * @param {string} childId
   * @param {string} childType - 'folders' or 'tactics'
   */
  static async removeChild(parentId, childId, childType = 'folders') {
    const updateData = {};
    updateData[childType] = _.pull(childId);
    await db.collection(COLLECTION).doc(parentId).update({ data: updateData });
  }

  /**
   * Get subfolders of a folder.
   * @param {string} parentId
   * @returns {Promise<Array>}
   */
  static async getSubfolders(parentId) {
    const res = await db.collection(COLLECTION).where({ parentId }).get();
    return res.data;
  }

  /**
   * Update parent of folders (batch operation).
   * @param {Array<string>} folderIds
   * @param {string} newParentId
   */
  static async updateParentBatch(folderIds, newParentId) {
    if (folderIds.length === 0) return;
    await db.collection(COLLECTION).where({ _id: _.in(folderIds) }).update({
      data: { parentId: newParentId }
    });
  }
}

module.exports = FolderModel;
