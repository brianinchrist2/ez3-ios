/**
 * File Name: admin.js
 * File Path: cloudfunctions/endzoneFunctions/controllers/admin.js
 * Version: v 2.3.0
 * Version Notes: 
 * 1. [Fix] auditPublicTactic: 审核通过后增加自动移位逻辑。
 * 2. [Logic] 通过后的战术将自动从 unpublished 目录移动到公共库 Root 目录。
 */
const { cloud, db, _, $ } = require('../utils/db');
const { getUid } = require('../utils/helpers');
const { convertCloudUrls } = require('../utils/url-helper');

const getAdminRole = async (uid) => {
    const res = await db.collection('administrators').where({ uid }).get();
    if (res.data.length > 0) return res.data[0].role || 'admin';
    return null;
};

const getUsersCount = async (event) => {
    const wxContext = cloud.getWXContext();
    try {
        const uid = getUid();
        const role = await getAdminRole(uid);
        if (!role) return { success: false, errMsg: 'Permission Denied' };
        
        const res = await db.collection('users').count();
        return { success: true, count: res.total };
    } catch (e) {
        return { success: false, errMsg: e.message };
    }
};

const getAllUsers = async (event) => {
    const wxContext = cloud.getWXContext();
    try {
        const uid = getUid();
        const role = await getAdminRole(uid);
        if (!role) return { success: false, errMsg: 'Permission Denied' };
        
        const res = await db.collection('users').limit(100).get();
        const users = await convertCloudUrls(cloud, res.data, 'profile.avatarUrl');
        
        return { success: true, users };
    } catch (e) {
        return { success: false, errMsg: e.message };
    }
};

const checkAdminStatus = async (event) => {
  const wxContext = cloud.getWXContext();
  try {
    const uid = getUid();
    const role = await getAdminRole(uid);
    return { success: true, isAdmin: !!role, role };
  } catch (e) { return { success: false, isAdmin: false, errMsg: e.message }; }
};

/**
 * 核心修复：审核动作执行器
 */
const auditPublicTactic = async (event) => {
  const { publicId, action, reason } = event;
  const wxContext = cloud.getWXContext();
  try {
    const uid = getUid();
    const role = await getAdminRole(uid);
    if (!role) return { success: false, errMsg: 'Permission Denied' };
    
    const isApprove = (action === 'APPROVE');
    const status = isApprove ? 'APPROVED' : 'REJECTED';
    
    const publicRecord = await db.collection('public_library').doc(publicId).get();
    if (!publicRecord.data) return { success: false, errMsg: 'Record not found' };
    
    const tacticId = publicRecord.data.tacticId;
    const updateData = { 
        status: status, 
        'auditInfo.adminUid': uid, 
        'auditInfo.approvedAt': db.serverDate(), 
        'auditInfo.rejectReason': reason || '' 
    };

    // [New Logic] 如果审核通过，自动将战术移动到公共库根目录 (Root)
    if (isApprove) {
        const rootRes = await db.collection('public_folders').where({ name: 'Root', isSystem: true }).get();
        if (rootRes.data.length > 0) {
            updateData.folderId = rootRes.data[0]._id;
        }
    }

    await db.collection('public_library').doc(publicId).update({ data: updateData });

    // 如果驳回，则标记战术为非公开
    if (status === 'REJECTED' && tacticId) {
       await db.collection('tactics').doc(tacticId).update({ data: { isPublic: false } });
    }
    
    return { success: true };
  } catch (e) { return { success: false, errMsg: e.message }; }
};

/**
 * [New] 获取最新的运营广告/公告
 */
const getLatestAd = async (event) => {
    const { userLevel, appVersion } = event;
    const now = new Date();

    try {
        // 只按 isActive + targetLevel 查询（类型安全），日期在 JS 层过滤
        // 避免 MongoDB 中字符串 vs Date BSON 类型不匹配问题
        const res = await db.collection('system_ads')
            .where({
                isActive: true,
                targetLevel: _.in(['', userLevel || 'BASIC'])
            })
            .orderBy('priority', 'desc')
            .limit(10)
            .get();

        // 日期过滤：兼容 String 和 Date 类型
        const validAds = res.data.filter(ad => {
            const start = new Date(ad.startTime);
            const end = new Date(ad.endTime);
            return start <= now && end >= now;
        });

        if (validAds.length === 0) return { success: true, ad: null };

        const ad = validAds[0];
        const [processedAd] = await convertCloudUrls(cloud, [ad], 'imageUrl');
        return { success: true, ad: processedAd };
    } catch (e) {
        return { success: false, errMsg: e.message };
    }
};

/**
 * 广告事件追踪（view / click / close）
 */
const trackAdEvent = async (event) => {
    const { adId, eventType } = event;
    if (!adId || !['view', 'click', 'close'].includes(eventType)) {
        return { success: false, errMsg: 'Invalid params' };
    }
    try {
        const fieldMap = { view: 'viewCount', click: 'clickCount', close: 'closeCount' };
        await db.collection('system_ads').doc(adId).update({
            data: { [fieldMap[eventType]]: _.inc(1) }
        });
        return { success: true };
    } catch (e) {
        return { success: false, errMsg: e.message };
    }
};

/**
 * [New] 公共库文件夹管理
 */
const managePublicFolder = async (event) => {
  const { action, folderId, name, parentId, order } = event;
  const wxContext = cloud.getWXContext();
  try {
    const uid = getUid();
    const role = await getAdminRole(uid);
    if (!role) return { success: false, errMsg: 'Permission Denied' };

    switch (action) {
      case 'CREATE':
        if (!name) return { success: false, errMsg: 'Missing name' };
        let targetParentId = parentId;
        // 如果 parentId 为空，则使用根目录作为父文件夹
        if (!targetParentId) {
          const rootRes = await db.collection('public_folders').where({ name: 'Root', isSystem: true }).get();
          if (rootRes.data.length === 0) {
            return { success: false, errMsg: 'Root folder not found' };
          }
          targetParentId = rootRes.data[0]._id;
        }
        const createRes = await db.collection('public_folders').add({
          data: {
            name,
            parentId: targetParentId,
            order: order || 0,
            isSystem: false,
            createTime: db.serverDate()
          }
        });
        return { success: true, id: createRes._id };

      case 'RENAME':
        if (!folderId || !name) return { success: false, errMsg: 'Missing params' };
        await db.collection('public_folders').doc(folderId).update({
          data: { name, updateTime: db.serverDate() }
        });
        return { success: true };

      case 'DELETE':
        if (!folderId) return { success: false, errMsg: 'Missing params' };
        const folderDoc = await db.collection('public_folders').doc(folderId).get();
        if (!folderDoc.data) return { success: false, errMsg: 'Folder not found' };
        if (folderDoc.data.isSystem) return { success: false, errMsg: 'Cannot delete system folder' };

        // 将该文件夹下的战术移回 Root
        const rootRes = await db.collection('public_folders').where({ name: 'Root', isSystem: true }).get();
        if (rootRes.data.length > 0) {
          const rootId = rootRes.data[0]._id;
          await db.collection('public_library').where({ folderId }).update({ data: { folderId: rootId } });
          // 将子文件夹也移到 Root
          await db.collection('public_folders').where({ parentId: folderId }).update({ data: { parentId: rootId } });
        }

        await db.collection('public_folders').doc(folderId).remove();
        return { success: true };

      default:
        return { success: false, errMsg: `Unknown action: ${action}` };
    }
  } catch (e) {
    return { success: false, errMsg: e.message };
  }
};

/**
 * [New] 移动公共库战术
 */
const movePublicTactic = async (event) => {
  const { publicId, targetFolderId } = event;
  const wxContext = cloud.getWXContext();
  try {
    const uid = getUid();
    const role = await getAdminRole(uid);
    if (!role) return { success: false, errMsg: 'Permission Denied' };

    if (!publicId || !targetFolderId) return { success: false, errMsg: 'Missing params' };

    await db.collection('public_library').doc(publicId).update({
      data: { 
        folderId: targetFolderId,
        updateTime: db.serverDate()
      }
    });
    
    return { success: true };
  } catch (e) {
    return { success: false, errMsg: e.message };
  }
};

/**
 * [New] 获取系统配置（支持后台修改）
 * 用于读取全局配置：游戏超时时间、特性开关等
 */
const getSystemConfig = async (event) => {
  const { key } = event;
  try {
    if (!key) {
      // 如果不指定 key，返回所有配置
      const res = await db.collection('system_configs').get();
      return { success: true, data: res.data };
    }
    
    // 指定 key 时，返回单个配置
    const res = await db.collection('system_configs').where({ key }).get();
    if (res.data.length === 0) {
      return { success: false, errMsg: `Config key not found: ${key}` };
    }
    
    return { success: true, data: res.data[0] };
  } catch (e) {
    return { success: false, errMsg: e.message };
  }
};

/**
 * [New] 更新系统配置（仅admin）
 */
const updateSystemConfig = async (event) => {
  const { key, value } = event;
  const wxContext = cloud.getWXContext();
  try {
    const uid = getUid();
    const role = await getAdminRole(uid);
    if (!role) return { success: false, errMsg: 'Permission Denied' };
    
    if (!key || value === undefined) return { success: false, errMsg: 'Missing params' };
    
    const res = await db.collection('system_configs').where({ key }).get();
    if (res.data.length === 0) {
      return { success: false, errMsg: `Config key not found: ${key}` };
    }
    
    const configId = res.data[0]._id;
    await db.collection('system_configs').doc(configId).update({
      data: {
        value,
        updatedAt: db.serverDate(),
        updatedBy: uid
      }
    });
    
    return { success: true };
  } catch (e) {
    return { success: false, errMsg: e.message };
  }
};

/**
 * [Temporary] Migrate Storage Paths to Relative
 */
const migrateStoragePaths = async (event) => {
    const PREFIX = 'cloud://cloud1-4g0snjd6711935b1.636c-cloud1-4g0snjd6711935b1-1400779143/';
    const MAPPING = {
        'users': ['profile.avatarUrl'],
        'teams': ['logoUrl'],
        'tactics': ['thumbnailUrl'],
        'ez_ai_analysis': ['videoUrl'],
        'advertisements': ['imageUrl'],
        'system_ads': ['imageUrl'],
        'public_library': ['thumbnailUrl'],
        'team_library': ['thumbnailUrl']
    };
    
    let totalUpdated = 0;

    for (const [colName, fields] of Object.entries(MAPPING)) {
        const res = await db.collection(colName).limit(100).get();
        for (const doc of res.data) {
            let hasChanged = false;
            let updatePayload = {};

            for (const fieldPath of fields) {
                const keys = fieldPath.split('.');
                let val = doc;
                for (const k of keys) val = val ? val[k] : null;

                if (val && typeof val === 'string' && val.startsWith(PREFIX)) {
                    const relativePath = val.replace(PREFIX, '');
                    updatePayload[fieldPath] = relativePath;
                    hasChanged = true;
                }
            }

            if (hasChanged) {
                await db.collection(colName).doc(doc._id).update({ data: updatePayload });
                totalUpdated++;
            }
        }
    }
    
    // Check if ASSET_BASE_URL exists
    const configRes = await db.collection('system_configs').where({ key: 'ASSET_BASE_URL' }).get();
    if (configRes.data.length > 0) {
        await db.collection('system_configs').doc(configRes.data[0]._id).update({
            data: {
                value: PREFIX,
                updateTime: db.serverDate()
            }
        });
    } else {
        await db.collection('system_configs').add({
            data: {
                key: 'ASSET_BASE_URL',
                value: PREFIX,
                remark: 'Global storage prefix for relative paths',
                updateTime: db.serverDate()
            }
        });
    }

    return { success: true, totalUpdated };
};

module.exports = {
    checkAdminStatus,
    auditPublicTactic,
    getLatestAd,
    trackAdEvent,
    managePublicFolder,
    movePublicTactic,
    getUsersCount,
    getAllUsers,
    getSystemConfig,
    updateSystemConfig,
    migrateStoragePaths
};