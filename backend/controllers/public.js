/**
 * File Name: public.js
 * File Path: cloudfunctions/endzoneFunctions/controllers/public.js
 * Version: v 2.0.1
 */
const { cloud, db, _, $ } = require('../utils/db');
const { getUid, isAccountActive } = require('../utils/helpers');
const { convertCloudUrls } = require('../utils/url-helper');
const { syncFileToR2 } = require('../utils/sync-helper');


const getPublicFolders = async (event) => {
  const { parentId, getAll } = event;
  const wxContext = cloud.getWXContext();
  try {
    const dbCmd = db.collection('public_folders');
    let query;
    
    // 获取当前用户权限
    const uid = getUid();
    const adminRes = await db.collection('administrators').where({ uid }).get();
    const isAdmin = adminRes.data.length > 0;

    if (getAll) {
      query = isAdmin ? {} : { name: _.neq('unpublished') };
    } else if (parentId) {
      // 查询子目录：如果是管理员，显示全部；如果是普通用户，排除 unpublished
      query = isAdmin ? { parentId } : { parentId, name: _.neq('unpublished') };
    } else {
      // 根目录查询：始终只返回物理 Root 节点，由前端自动进入
      query = { isSystem: true, name: 'Root' };
    }
    
    const res = await dbCmd.where(query).orderBy('order', 'asc').get();
    return { success: true, data: res.data };
  } catch (e) { return { success: false, errMsg: e.message }; }
};

const submitToPublic = async (event) => {
  const { tacticId } = event;
  const wxContext = cloud.getWXContext();
  try {
    const uid = getUid();

    // 检查账户有效期
    const userRes = await db.collection('users').where({ uid }).field({ account_level: true, end_date: true }).get();
    if (!isAccountActive(userRes.data[0])) {
        return { success: false, errCode: 'PERMISSION_DENIED', errMsg: 'Account expired or restricted' };
    }

    const unpubRes = await db.collection('public_folders').where({ name: 'unpublished' }).get();

    const targetFolderId = unpubRes.data[0]._id;
    await db.collection('public_library').add({ data: { tacticId, folderId: targetFolderId, authorUid: uid, status: 'PENDING', createTime: db.serverDate(), updateTime: db.serverDate() } });
    await db.collection('tactics').doc(tacticId).update({ data: { isPublic: true } });
    return { success: true };
  } catch (e) { return { success: false, errMsg: e.message }; }
};

const getPublicLibrary = async (event) => {
  const { folderId, page = 1, pageSize = 20 } = event;
  const skip = (page - 1) * pageSize;
  try {
    const aggResult = await db.collection('public_library').aggregate()
      .match({ folderId }).sort({ updateTime: -1 }).skip(skip).limit(pageSize)
      .lookup({ from: 'tactics', localField: 'tacticId', foreignField: '_id', as: 't' })
      .lookup({ from: 'users', localField: 'authorUid', foreignField: 'uid', as: 'u' })
      .project({ _id: 1, tacticId: 1, status: 1, title: $.arrayElemAt(['$t.title', 0]), thumbnailUrl: $.arrayElemAt(['$t.thumbnailUrl', 0]), authorName: $.arrayElemAt(['$u.profile.nickName', 0]), authorAvatar: $.arrayElemAt(['$u.profile.avatarUrl', 0]) })
      .end();
    
    const list = aggResult.list || [];
    const finalData = await convertCloudUrls(cloud, list, ['thumbnailUrl', 'authorAvatar']);

      // [Lazy Sync] Background migrate thumbnails and author avatars to R2
      list.forEach(item => {
          if (item.thumbnailUrl && typeof item.thumbnailUrl === 'string' && !item.thumbnailUrl.startsWith('http')) {
              syncFileToR2(item.thumbnailUrl, undefined, { autoCleanup: true }).catch(() => {});
          }
          if (item.authorAvatar && typeof item.authorAvatar === 'string' && !item.authorAvatar.startsWith('http')) {
              syncFileToR2(item.authorAvatar, undefined, { autoCleanup: true }).catch(() => {});
          }
      });

      return { success: true, list: finalData };
  } catch (e) { return { success: false, errMsg: e.message }; }
};

const revokePublicTactic = async (event) => {
  const { tacticId } = event;
  const wxContext = cloud.getWXContext();
  try {
    // 验证用户身份
    const uid = getUid();
    if (!uid) {
      return { success: false, errCode: 'UNAUTHORIZED', errMsg: 'User not authenticated' };
    }

    // 查询公开库记录，验证所有权
    const pubRes = await db.collection('public_library').where({ tacticId }).get();
    if (pubRes.data.length === 0) {
      return { success: false, errCode: 'NOT_FOUND', errMsg: 'Tactic not found in public library' };
    }

    const pubRecord = pubRes.data[0];

    // 检查是否为作者或管理员
    const adminRes = await db.collection('administrators').where({ uid }).get();
    const isAdmin = adminRes.data.length > 0;

    if (pubRecord.authorUid !== uid && !isAdmin) {
      return { success: false, errCode: 'PERMISSION_DENIED', errMsg: 'You can only revoke your own tactics' };
    }

    // 移除公开库记录
    await db.collection('public_library').where({ tacticId }).remove();
    await db.collection('tactics').doc(tacticId).update({ data: { isPublic: false } });
    return { success: true };
  } catch (e) { return { success: false, errCode: 'SYSTEM_ERROR', errMsg: e.message }; }
};

module.exports = { getPublicFolders, submitToPublic, getPublicLibrary, revokePublicTactic };