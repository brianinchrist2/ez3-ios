/**
 * File Name: comment.js
 * File Path: cloudfunctions/endzoneFunctions/controllers/team/comment.js
 * Version: v 1.0.0
 * Description: 战术库评论系统逻辑
 */
const { cloud, db, _, $ } = require('../../utils/db');
const { getUid, safeError } = require('../../utils/helpers');

const addTeamTacticComment = async (event) => {
    const { libraryId, content } = event;
    const wxContext = cloud.getWXContext();
    if (!libraryId || !content) return { success: false, errMsg: 'Missing params' };

    try {
        const uid = getUid();
        
        // 简单鉴权：确保是该队成员（通过 libraryId 反查 teamId 再查 member）
        const libRes = await db.collection('team_library').doc(libraryId).get();
        const teamId = libRes.data.teamId;
        
        const memberRes = await db.collection('team_members').where({ teamId, uid }).count();
        if (memberRes.total === 0) return { success: false, errMsg: 'Permission Denied' };

        const userRes = await db.collection('users').where({ uid }).field({'profile':1}).get();
        const profile = userRes.data[0]?.profile || {};

        await db.collection('team_tactic_comments').add({
            data: {
                libraryId,
                teamId, // 冗余字段方便查询
                authorUid: uid,
                authorName: profile.nickName || 'User',
                authorAvatar: profile.avatarUrl || '',
                content: content.trim(),
                createTime: db.serverDate()
            }
        });
        return { success: true };
    } catch (e) { return safeError('addTeamTacticComment', e); }
};

const getTeamTacticComments = async (event) => {
    const { libraryId } = event;
    try {
        const res = await db.collection('team_tactic_comments')
            .where({ libraryId })
            .orderBy('createTime', 'desc')
            .get();
        
        let comments = res.data;
        // 头像处理略
        return { success: true, data: comments };
    } catch (e) { return safeError('getTeamTacticComments', e); }
};

const deleteTeamTacticComment = async (event) => {
    const { commentId } = event;
    const wxContext = cloud.getWXContext();
    
    try {
        const uid = getUid();
        
        // 1. 获取评论信息
        const commentRes = await db.collection('team_tactic_comments').doc(commentId).get();
        const comment = commentRes.data;
        
        let canDelete = false;

        // 2. 鉴权：如果是作者本人，允许删除
        if (comment.authorUid === uid) {
            canDelete = true;
        } else {
            // 3. 鉴权：如果是领队或教练，允许删除
            const memberRes = await db.collection('team_members').where({
                teamId: comment.teamId,
                uid: uid,
                role: _.in(['COMMANDER', 'COACH'])
            }).count();
            
            if (memberRes.total > 0) canDelete = true;
        }

        if (!canDelete) return { success: false, errMsg: 'Permission Denied' };

        // 4. 执行删除
        await db.collection('team_tactic_comments').doc(commentId).remove();
        return { success: true };

    } catch (e) { return safeError('deleteTeamTacticComment', e); }
};

module.exports = {
  addTeamTacticComment, getTeamTacticComments, deleteTeamTacticComment
};