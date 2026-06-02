/**
 * File Name: library.js
 * File Path: cloudfunctions/endzoneFunctions/controllers/team/library.js
 * Version: v 2.6.1
 * Version Notes: 
 * 1. [Full] 补全所有被省略的函数逻辑，提供完整生产代码。
 * 2. [Fix] getTeamLibrary: 增强数据投影，包含 type (战术类型), createTime (入库时间) 以及原始备注 (sceneData.note)。
 * 3. [Auth] 接入统一的 checkTeamRole 鉴权助手，确保操作安全。
 */
const { cloud, db, _, $ } = require('../../utils/db');
const { getUid, checkTeamRole, safeError } = require('../../utils/helpers');
const { convertCloudUrls } = require('../../utils/url-helper');

/**
 * 成员提交战术到球队库
 */
const submitTeamTactic = async (event) => {
    const { teamId, tacticId } = event;
    const wxContext = cloud.getWXContext();
    try {
        const uid = getUid();
        // 允许正式成员（领队、教练、队员）提交
        if (!(await checkTeamRole(teamId, uid, ['COMMANDER', 'COACH', 'PLAYER']))) {
            return { success: false, errMsg: 'Permission Denied' };
        }

        // 检查是否已经存在（防止重复提交）
        const exist = await db.collection('team_library').where({ teamId, tacticId }).count();
        if (exist.total > 0) return { success: false, errMsg: 'Already submitted' };

        await db.collection('team_library').add({ 
            data: { 
                teamId, 
                tacticId, 
                submitterUid: uid, 
                status: 'PENDING', 
                folderId: null, 
                createTime: db.serverDate(), 
                updateTime: db.serverDate() 
            } 
        });
        return { success: true };
    } catch (e) { return safeError('submitTeamTactic', e); }
};

/**
 * 管理员审核战术
 */
const auditTeamTactic = async (event) => {
    const { libraryId, action } = event; 
    const wxContext = cloud.getWXContext();
    try {
        const uid = getUid();
        const libRes = await db.collection('team_library').doc(libraryId).get();
        if (!libRes.data) return { success: false, errMsg: 'Record not found' };

        // 仅允许管理层审核
        if (!(await checkTeamRole(libRes.data.teamId, uid))) {
            return { success: false, errMsg: 'Admin only' };
        }

        const status = (action === 'APPROVE') ? 'APPROVED' : 'REJECTED';
        await db.collection('team_library').doc(libraryId).update({ 
            data: { 
                status, 
                auditorUid: uid, 
                auditTime: db.serverDate(),
                updateTime: db.serverDate()
            } 
        });
        return { success: true };
    } catch (e) { return safeError('auditTeamTactic', e); }
};

/**
 * 撤回提交的战术
 */
const revokeTeamTactic = async (event) => {
    const { libraryId } = event;
    const wxContext = cloud.getWXContext();
    try {
        const uid = getUid();
        const libRes = await db.collection('team_library').doc(libraryId).get();
        if (!libRes.data) return { success: false, errMsg: 'Record not found' };

        // 提交者本人或管理层可以撤销
        const isAuthor = (libRes.data.submitterUid === uid);
        const isManager = await checkTeamRole(libRes.data.teamId, uid);
        
        if (!isAuthor && !isManager) return { success: false, errMsg: 'Denied' };

        await db.collection('team_library').doc(libraryId).remove();
        return { success: true };
    } catch (e) { return safeError('revokeTeamTactic', e); }
};

/**
 * 获取球队库列表（核心增强版）
 */
const getTeamLibrary = async (event) => {
    const { teamId, status } = event; 
    const queryStatus = status || 'APPROVED';
    try {
        const list = await db.collection('team_library').aggregate()
            .match({ teamId, status: queryStatus }).sort({ createTime: -1 })
            .lookup({ from: 'tactics', localField: 'tacticId', foreignField: '_id', as: 't' })
            .lookup({ from: 'users', localField: 'submitterUid', foreignField: 'uid', as: 's' })
            .project({ 
                _id: 1, 
                tacticId: 1, 
                folderId: 1, 
                status: 1,
                createTime: 1, 
                title: $.arrayElemAt(['$t.title', 0]), 
                thumbnailUrl: $.arrayElemAt(['$t.thumbnailUrl', 0]), 
                type: $.arrayElemAt(['$t.type', 0]), 
                note: $.arrayElemAt(['$t.sceneData.note', 0]), 
                submitterName: $.arrayElemAt(['$s.profile.nickName', 0]),
                submitterAvatar: $.arrayElemAt(['$s.profile.avatarUrl', 0])
            })
            .end();
        
        // 转换云存储缩略图和头像 URL
        const items = await convertCloudUrls(cloud, list.list, ['thumbnailUrl', 'submitterAvatar']);
        return { success: true, data: items };
    } catch (e) { return safeError('getTeamLibrary', e); }
};

/**
 * 创建球队专用文件夹
 */
const createTeamFolder = async (event) => {
    const { teamId, name, parentId } = event;
    const wxContext = cloud.getWXContext();
    try {
        const uid = getUid();
        if (!(await checkTeamRole(teamId, uid))) return { success: false, errMsg: 'Denied' };

        await db.collection('team_folders').add({ 
            data: { 
                teamId, 
                name: name.trim(), 
                parentId: parentId || null, 
                createTime: db.serverDate(), 
                creatorUid: uid 
            } 
        });
        return { success: true };
    } catch(e) { return safeError('createTeamFolder', e); }
};

/**
 * 获取球队文件夹结构
 */
const getTeamFolders = async (event) => {
    const { teamId } = event;
    try {
        const res = await db.collection('team_folders').where({ teamId }).orderBy('name', 'asc').get();
        return { success: true, data: res.data };
    } catch(e) { return safeError('getTeamFolders', e); }
};

/**
 * 重命名球队文件夹
 */
const renameTeamFolder = async (event) => {
    const { folderId, name } = event;
    const wxContext = cloud.getWXContext();
    try {
        const uid = getUid();
        const f = await db.collection('team_folders').doc(folderId).get();
        if (!(await checkTeamRole(f.data.teamId, uid))) return { success: false, errMsg: 'Denied' };

        await db.collection('team_folders').doc(folderId).update({ data: { name: name.trim() } });
        return { success: true };
    } catch(e) { return safeError('renameTeamFolder', e); }
};

/**
 * 删除球队文件夹
 */
const deleteTeamFolder = async (event) => {
    const { folderId } = event;
    const wxContext = cloud.getWXContext();
    try {
        const uid = getUid();
        const fRes = await db.collection('team_folders').doc(folderId).get();
        const f = fRes.data;
        if (!(await checkTeamRole(f.teamId, uid))) return { success: false, errMsg: 'Denied' };

        // 逻辑：将该文件夹下的所有战术移至根目录
        await db.collection('team_library').where({ folderId }).update({ data: { folderId: null } });

        // 删除文件夹
        await db.collection('team_folders').doc(folderId).remove();
        return { success: true };
    } catch(e) { return safeError('deleteTeamFolder', e); }
};

/**
 * 在球队内部移动战术本位置
 */
const moveTeamTactic = async (event) => {
    const { libraryId, folderId } = event;
    const wxContext = cloud.getWXContext();
    try {
        const uid = getUid();
        const lib = await db.collection('team_library').doc(libraryId).get();
        if (!(await checkTeamRole(lib.data.teamId, uid))) return { success: false, errMsg: 'Denied' };

        await db.collection('team_library').doc(libraryId).update({ data: { folderId: folderId || null } });
        return { success: true };
    } catch(e) { return safeError('moveTeamTactic', e); }
};

module.exports = { 
    submitTeamTactic, 
    auditTeamTactic, 
    revokeTeamTactic, 
    getTeamLibrary, 
    createTeamFolder, 
    getTeamFolders, 
    renameTeamFolder, 
    deleteTeamFolder, 
    moveTeamTactic 
};