/**
 * File Name: template.js
 * File Path: cloudfunctions/endzoneFunctions/controllers/team/template.js
 * Version: v 1.2.1
 * Version Notes: 
 * 1. [Fix] updateTeamTemplate: 增加对 description 字段的支持，修复自动保存失效的问题。
 * 2. [Inherit] 保持对 'DELETE_FIELD' 指令的支持及动态 slot 长度处理。
 */
const { cloud, db, _, $ } = require('../../utils/db');
const { getUid, checkTeamRole, safeError } = require('../../utils/helpers');
const { convertCloudUrls } = require('../../utils/url-helper');

// 创建新模板
const createTeamTemplate = async (event) => {
    const { teamId, title } = event;
    const wxContext = cloud.getWXContext();

    try {
        const uid = getUid();
        
        // 如果提供了 teamId，检查球队权限；否则视为个人模板
        if (teamId) {
            if (!(await checkTeamRole(teamId, uid))) return { success: false, errMsg: 'Permission Denied' };
        }

        // 初始创建 9 个档位
        const emptySlots = {};
        for(let i=0; i<9; i++) { emptySlots[i] = null; }

        const res = await db.collection('team_templates').add({
            data: {
                teamId: teamId || null, // 支持个人模板 (teamId 为 null)
                title: title || 'New Playbook',
                description: '', // 显式初始化说明字段
                slots: emptySlots,
                createTime: db.serverDate(),
                updateTime: db.serverDate(),
                creatorUid: uid
            }
        });
        return { success: true, id: res._id };
    } catch (e) { return safeError('createTeamTemplate', e); }
};

// 获取模板列表
const getTeamTemplates = async (event) => {
    const { teamId } = event;
    const wxContext = cloud.getWXContext();

    try {
        const uid = getUid();
        const query = {};
        
        if (teamId) {
            query.teamId = teamId;
        } else {
            // 个人模板查询逻辑：teamId 为 null 且属于当前用户
            query.teamId = null;
            query.creatorUid = uid;
        }

        const res = await db.collection('team_templates')
            .where(query)
            .orderBy('updateTime', 'desc')
            .get();
        return { success: true, data: res.data };
    } catch (e) { return safeError('getTeamTemplates', e); }
};

// 获取模板详情
const getTemplateDetail = async (event) => {
    const { templateId } = event;
    if (!templateId) return { success: false, errMsg: 'Missing ID' };

    try {
        const tRes = await db.collection('team_templates').doc(templateId).get();
        const template = tRes.data;
        const slots = template.slots || {};
        
        const slotIndexes = Object.keys(slots).map(Number).sort((a,b) => a - b);
        const tacticIds = Object.values(slots).filter(id => id);
        
        let tacticMap = {};
        if (tacticIds.length > 0) {
            const tacticsRes = await db.collection('tactics')
                .where({ _id: _.in(tacticIds) })
                .field({ title: true, thumbnailUrl: true, type: true })
                .get();
            
            const convertedList = await convertCloudUrls(cloud, tacticsRes.data, 'thumbnailUrl');
            convertedList.forEach(t => { tacticMap[t._id] = t; });
        }

        const filledSlots = [];
        for(const i of slotIndexes) {
            const tid = slots[i];
            filledSlots.push({
                index: i,
                tacticId: tid,
                tacticData: tid ? tacticMap[tid] : null
            });
        }

        return { success: true, data: { ...template, filledSlots } };
    } catch (e) { return safeError('getTemplateDetail', e); }
};

/**
 * [Fixed] 更新插槽与说明逻辑
 */
const updateTeamTemplate = async (event) => {
    // [Modified] 增加对 description 字段的解析
    const { templateId, slotIndex, tacticId, title, description } = event;
    const wxContext = cloud.getWXContext();
    
    try {
        const uid = getUid();
        const tRes = await db.collection('team_templates').doc(templateId).get();
        if (!tRes.data) return { success: false, errMsg: 'Not found' };
        
        const templateData = tRes.data;
        if (templateData.teamId) {
            // 球队模式：检查角色
            if (!(await checkTeamRole(templateData.teamId, uid))) return { success: false, errMsg: 'Permission Denied' };
        } else {
            // 个人模式：检查所有权
            if (templateData.creatorUid !== uid) return { success: false, errMsg: 'Ownership Required' };
        }

        const updateData = { updateTime: db.serverDate() };
        
        // 字段更新映射
        if (title !== undefined) updateData.title = title;
        
        // [New] 修复点：将 description 写入更新载荷
        if (description !== undefined) updateData.description = description;

        if (slotIndex !== undefined) {
            if (tacticId === 'DELETE_FIELD') {
                updateData[`slots.${slotIndex}`] = _.remove(); 
            } else {
                updateData[`slots.${slotIndex}`] = tacticId || null;
            }
        }

        await db.collection('team_templates').doc(templateId).update({ data: updateData });
        return { success: true };
    } catch (e) { return safeError('updateTeamTemplate', e); }
};

// 删除模板
const deleteTeamTemplate = async (event) => {
    const { templateId } = event;
    const wxContext = cloud.getWXContext();
    try {
        const uid = getUid();
        const tRes = await db.collection('team_templates').doc(templateId).get();
        if (!tRes.data) return { success: false, errMsg: 'Not found' };
        
        const templateData = tRes.data;
        if (templateData.teamId) {
            if (!(await checkTeamRole(templateData.teamId, uid))) return { success: false, errMsg: 'Permission Denied' };
        } else {
            if (templateData.creatorUid !== uid) return { success: false, errMsg: 'Ownership Required' };
        }

        await db.collection('team_templates').doc(templateId).remove();
        return { success: true };
    } catch (e) { return safeError('deleteTeamTemplate', e); }
};

module.exports = {
    createTeamTemplate,
    getTeamTemplates,
    getTemplateDetail,
    updateTeamTemplate,
    deleteTeamTemplate
};