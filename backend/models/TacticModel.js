/**
 * File Name: TacticModel.js
 * File Path: cloudfunctions/endzoneFunctions/models/TacticModel.js
 * Description: Data Access Object (DAO) for Tactics.
 * Encapsulates direct database operations, separating data access from business logic.
 */
const { db, _ } = require('../utils/db');

const COLLECTION = 'tactics';
const FOLDER_COLLECTION = 'folders';

class TacticModel {
  
  /**
   * Count tactics for a specific user.
   * @param {string} userId 
   * @returns {Promise<number>}
   */
  static async countByUser(userId) {
    const res = await db.collection(COLLECTION)
      .where({ userId, ...TacticModel.activeFilter() })
      .count();
    return res.total;
  }

  /**
   * Get a tactic by ID.
   * @param {string} id 
   * @returns {Promise<Object|null>}
   */
  static async getById(id) {
    try {
      const res = await db.collection(COLLECTION).doc(id).get();
      if (!res.data || res.data.deletedAt) return null;
      return res.data;
    } catch (e) {
      return null;
    }
  }

  /**
   * Get multiple tactics by IDs.
   * @param {Array<string>} ids 
   * @returns {Promise<Array>}
   */
  static async getByIds(ids) {
    
    if (!ids || !Array.isArray(ids) || ids.length === 0) return [];
    // 过滤掉非法 ID，并确保去重
    const cleanIds = [...new Set(ids.filter(id => id && typeof id === 'string'))];
    
    if (cleanIds.length === 0) return [];
    
    // 如果只有一个 ID，使用简单的查询
    if (cleanIds.length === 1) {
      try {
        const res = await db.collection(COLLECTION).doc(cleanIds[0]).get();
        return res.data ? [res.data] : [];
      } catch (error) {
        console.error('[TacticModel.getByIds] Single doc query error:', error);
        return [];
      }
    }
    
    // 对于多个 ID，使用 or 查询而不是 in 操作符
    try {
      // 构建 or 条件数组
      const orConditions = cleanIds.map(id => ({ _id: id }));
      const res = await db.collection(COLLECTION).where(_.or(orConditions)).get();
      return res.data;
    } catch (error) {
      console.error('[TacticModel.getByIds] Or query error:', error);
      
      // 如果 or 查询失败，尝试使用 in 操作符（原始方法）
      try {
        const res = await db.collection(COLLECTION).where({
          _id: _.in(cleanIds)
        }).get();
        return res.data;
      } catch (inError) {
        console.error('[TacticModel.getByIds] In query also failed:', inError);
        throw inError;
      }
    }
  }

  /**
   * List tactics for a user, ordered by update time.
   * @param {string} userId 
   * @returns {Promise<Array>}
   */
  static async listByUser(userId) {
    
    // 验证 userId
    if (!userId || typeof userId !== 'string') throw new Error('Invalid userId');
    const cleanUserId = userId.trim();
    if (cleanUserId.length === 0) throw new Error('Empty userId');
    
    try {
      const queryCondition = { userId: cleanUserId, ...TacticModel.activeFilter() };
      
      // [Fix] Always skip orderBy in DB query to prevent "Unexpected token $" error in SDK
      // [Perf] Exclude sceneData from list queries — only needed in getDetail
      const res = await db.collection(COLLECTION)
        .where(queryCondition)
        .field({ sceneData: false })
        .get();
      
      // Sort in memory
      return res.data.sort((a, b) => {
        const tA = a.updateTime instanceof Date ? a.updateTime.getTime() : (new Date(a.updateTime).getTime() || 0);
        const tB = b.updateTime instanceof Date ? b.updateTime.getTime() : (new Date(b.updateTime).getTime() || 0);
        return tB - tA;
      });
      
    } catch (error) {
      console.error('[TacticModel.listByUser] Query error:', error);
      throw error;
    }
  }

  /**
   * Create a new tactic.
   * @param {Object} data
   * @returns {Promise<{id: string, updateTime: Date|null}>}
   */
  static async create(data) {
    const payload = {
      ...data,
      createTime: db.serverDate(),
      updateTime: db.serverDate()
    };
    const res = await db.collection(COLLECTION).add({ data: payload });
    const created = await db.collection(COLLECTION)
      .where({ _id: res._id })
      .field({ updateTime: true })
      .get();
    return { id: res._id, updateTime: created.data[0]?.updateTime || null };
  }

  /**
   * Update an existing tactic.
   * @param {string} id
   * @param {Object} data
   * @returns {Promise<Date|null>} serverUpdateTime
   */
  static async update(id, data) {
    const payload = {
      ...data,
      updateTime: db.serverDate()
    };
    await db.collection(COLLECTION).doc(id).update({ data: payload });
    const updated = await db.collection(COLLECTION)
      .where({ _id: id })
      .field({ updateTime: true })
      .get();
    return updated.data[0]?.updateTime || null;
  }

  /**
   * Delete a tactic.
   * @param {string} id 
   */
  static async delete(id) {
    await db.collection(COLLECTION).doc(id).remove();
  }

  /**
   * Manage Folder Linkage (Atom-like operation).
   * Removes tactic from old folder and adds to new folder.
   * @param {string} tacticId 
   * @param {string} oldFolderId 
   * @param {string} newFolderId 
   */
  static async updateFolderLink(tacticId, oldFolderId, newFolderId) {
    if (oldFolderId && oldFolderId !== newFolderId) {
      await db.collection(FOLDER_COLLECTION).doc(oldFolderId).update({
        data: { tactics: _.pull(tacticId) }
      }).catch(console.error); // Ignore if folder doesn't exist
    }
    
    if (newFolderId && newFolderId !== oldFolderId) {
      await db.collection(FOLDER_COLLECTION).doc(newFolderId).update({
        data: { tactics: _.addToSet(tacticId) }
      }).catch(console.error);
    }
  }

  /**
   * Remove tactic from a folder (e.g. on delete).
   * @param {string} tacticId
   * @param {string} folderId
   */
  static async removeFromFolder(tacticId, folderId) {
    if (folderId) {
      await db.collection(FOLDER_COLLECTION).doc(folderId).update({
        data: { tactics: _.pull(tacticId) }
      }).catch(console.error);
    }
  }

  /**
   * 返回排除软删除文档的基础查询条件。
   * 所有对外查询必须通过此方法添加过滤。
   */
  static activeFilter() {
    return { deletedAt: _.exists(false) };
    // 注意：新文档不会写入 deletedAt:null，因此 _.exists(false) 足够。
  }

  /**
   * 软删除一个战术本。同时更新 updateTime，使 listChangedSince 能检测到此变更。
   */
  static async softDelete(id) {
    await db.collection(COLLECTION).doc(id).update({
      data: {
        deletedAt: db.serverDate(),
        updateTime: db.serverDate(),
        status: 'DELETED'
      }
    });
  }

  /**
   * 返回指定时间之后有变更（新增/更新/软删除）的文档列表，用于增量同步。
   * 软删除时也更新了 updateTime，因此单一条件即可覆盖所有变更类型。
   */
  static async listChangedSince(userId, since) {
    const sinceDate = since instanceof Date ? since : new Date(since);
    const res = await db.collection(COLLECTION)
      .where({ userId, updateTime: _.gt(sinceDate) })
      .get();
    return res.data;
  }
}

module.exports = TacticModel;