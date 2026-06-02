/**
 * File Name: folder.js
 * File Path: cloudfunctions/endzoneFunctions/controllers/folder.js
 * Version: v 1.2.0
 * Version Notes:
 * 1. [Security] Added ownership checks to deleteFolder and renameFolder
 * 2. [Security] Replaced raw error messages with safeError helper
 * 3. [Security] Added input validation to prevent malformed requests
 */
const { cloud, db, _ } = require('../utils/db');
const { getUid, getSafeUserUid, safeError, isAccountActive } = require('../utils/helpers');
const V = require('../utils/validator');

const createFolder = async (event) => {
  let { name, parentId } = event;

  // Validate input
  const err = V.check(V.string(name, 'name', 100));
  if (err) return err;

  const wxContext = cloud.getWXContext();
  const uid = wxContext.UID;
  try {
    if (!uid) return { success: false, errCode: 'USER_NOT_FOUND' };

    // [Security] Check account validity
    const userRes = await db.collection('users').where({ uid }).field({ account_level: true, end_date: true }).get();
    if (!isAccountActive(userRes.data[0])) {
        return { success: false, errCode: 'PERMISSION_DENIED', errMsg: 'Account expired or restricted' };
    }
    const isNamingRoot = name.toLowerCase() === 'root';
    if (!parentId) {
      if (isNamingRoot) parentId = null;
      else {
        const rootQuery = await db.collection('folders').where({ userId: uid, name: 'Root', deletedAt: _.exists(false) }).get();
        if (rootQuery.data.length > 0) parentId = rootQuery.data[0]._id;
        else return { success: false, errMsg: "System Root not found." };
      }
    }
    const res = await db.collection('folders').add({
      data: {
        uid: uid,
        userId: uid,
        name: name,
        parentId: parentId || null,
        folders: [],
        tactics: [],
        createTime: db.serverDate()
      }
    });
    if (parentId) { await db.collection('folders').doc(parentId).update({ data: { folders: _.addToSet(res._id) } }); }
    return { success: true, id: res._id };
  } catch (e) { return safeError('createFolder', e); }
};

const deleteFolder = async (event) => {
  const { id } = event;

  // Validate input
  const err = V.check(V.id(id));
  if (err) return err;

  const wxContext = cloud.getWXContext();
  const uid = wxContext.UID;

  try {
    if (!uid) return { success: false, errCode: 'USER_NOT_FOUND' };

    const folderRes = await db.collection('folders').doc(id).get();
    const folder = folderRes.data;
    if (!folder) return { success: false, errMsg: 'Folder not found' };

    // [Security] Check account validity
    const userRes = await db.collection('users').where({ uid }).field({ account_level: true, end_date: true }).get();
    if (!isAccountActive(userRes.data[0])) {
        return { success: false, errCode: 'PERMISSION_DENIED', errMsg: 'Account expired or restricted' };
    }

    if (uid !== folder.userId) {
      return { success: false, errCode: 'PERMISSION_DENIED', errMsg: 'Cannot delete folder you do not own.' };
    }

    const parentId = folder.parentId;
    if (parentId) { await db.collection('folders').doc(parentId).update({ data: { folders: _.pull(id) } }); }
    
    // Find Root
    const rootRes = await db.collection('folders').where({ name: 'Root', userId: uid }).get();
    let rootId = rootRes.data[0]?._id;
    if (rootId && rootId !== id) {
      // Move tactics to Root
      const tacticsInFolder = await db.collection('tactics')
        .where({ folderId: id, deletedAt: _.exists(false) })
        .get();
      const tacticIds = tacticsInFolder.data.map(t => t._id);
      if (tacticIds.length > 0) {
        await db.collection('tactics').where({ folderId: id }).update({ data: { folderId: rootId } });
        await db.collection('folders').doc(rootId).update({ data: { tactics: _.addToSet(_.each(tacticIds)) } });
      }
      // Move subfolders to Root
      const subFolders = await db.collection('folders')
        .where({ parentId: id, deletedAt: _.exists(false) })
        .get();
      const subFolderIds = subFolders.data.map(f => f._id);
      if (subFolderIds.length > 0) {
        await db.collection('folders').where({ parentId: id }).update({ data: { parentId: rootId } });
        await db.collection('folders').doc(rootId).update({ data: { folders: _.addToSet(_.each(subFolderIds)) } });
      }
    }
    await db.collection('folders').doc(id).update({
      data: { deletedAt: db.serverDate(), updateTime: db.serverDate(), status: 'DELETED' }
    });
    return { success: true };
  } catch (e) { return safeError('deleteFolder', e); }
};

// [New] Rename Folder Logic
const renameFolder = async (event) => {
  const { id, name } = event;
  if (!id || !name) return { success: false, errMsg: 'Missing params' };

  const wxContext = cloud.getWXContext();
  const uid = wxContext.UID;

  try {
    if (!uid) return { success: false, errCode: 'USER_NOT_FOUND' };

    // [Security] Check if this is a public folder - public folders must use admin.managePublicFolder
    const publicFolderRes = await db.collection('public_folders').doc(id).get();
    if (publicFolderRes.data) {
      return {
        success: false,
        errCode: 'WRONG_API',
        errMsg: 'Public folders must use admin.managePublicFolder for rename operation'
      };
    }

    // [Security] Check account validity
    const userRes = await db.collection('users').where({ uid }).field({ account_level: true, end_date: true }).get();
    if (!isAccountActive(userRes.data[0])) {
        return { success: false, errCode: 'PERMISSION_DENIED', errMsg: 'Account expired or restricted' };
    }

    // Ownership check
    const folderRes = await db.collection('folders').doc(id).get();
    const folder = folderRes.data;
    if (!folder) return { success: false, errMsg: 'Folder not found' };

    if (uid !== folder.userId) {
      return { success: false, errCode: 'PERMISSION_DENIED', errMsg: 'Cannot rename folder you do not own.' };
    }

    await db.collection('folders').doc(id).update({
      data: { name: name, updateTime: db.serverDate() }
    });
    return { success: true };
  } catch(e) {
    return safeError('renameFolder', e);
  }
};

const moveFolder = async (event) => {
  const { id, newParentId } = event;

  if (!id) return { success: false, errMsg: 'Missing id' };

  const wxContext = cloud.getWXContext();
  const uid = wxContext.UID;

  try {
    if (!uid) return { success: false, errCode: 'USER_NOT_FOUND' };

    // [Security] Check account validity
    const userRes = await db.collection('users').where({ uid }).field({ account_level: true, end_date: true }).get();
    if (!isAccountActive(userRes.data[0])) {
      return { success: false, errCode: 'PERMISSION_DENIED', errMsg: 'Account expired or restricted' };
    }

    // Get folder and verify ownership
    const folderRes = await db.collection('folders').doc(id).get();
    const folder = folderRes.data;
    if (!folder) return { success: false, errMsg: 'Folder not found' };

    if (uid !== folder.userId) {
      return { success: false, errCode: 'PERMISSION_DENIED', errMsg: 'Cannot move folder you do not own.' };
    }

    const oldParentId = folder.parentId;

    // [Security] Verify destination folder belongs to caller
    if (newParentId) {
      const targetRes = await db.collection('folders').doc(newParentId).get();
      const targetFolder = targetRes.data;
      if (!targetFolder) return { success: false, errMsg: 'Target folder not found' };

      if (uid !== targetFolder.userId) {
        return { success: false, errCode: 'PERMISSION_DENIED', errMsg: 'Cannot move to a folder you do not own.' };
      }
    }

    // Remove from old parent's folders array
    if (oldParentId) {
      await db.collection('folders').doc(oldParentId).update({ data: { folders: _.pull(id) } });
    }

    // Update folder's parentId
    await db.collection('folders').doc(id).update({ data: { parentId: newParentId || null, updateTime: db.serverDate() } });

    // Add to new parent's folders array
    if (newParentId) {
      await db.collection('folders').doc(newParentId).update({ data: { folders: _.addToSet(id) } });
    }

    return { success: true };
  } catch (e) {
    return safeError('moveFolder', e);
  }
};

module.exports = {
  createFolder,
  deleteFolder,
  renameFolder,
  moveFolder
};