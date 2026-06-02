/**
 * File Name: social.js
 * File Path: cloudfunctions/endzoneFunctions/controllers/team/social.js
 * Version: v 1.3.1
 */
const { cloud, db, _, $ } = require('../../utils/db');
const { getUid, checkTeamRole, safeError } = require('../../utils/helpers');
const { convertCloudUrls } = require('../../utils/url-helper');

const addTeamNotice = async (event) => {
    const { teamId, content } = event;
    const wxContext = cloud.getWXContext();
    try {
        const uid = getUid();
        if (!(await checkTeamRole(teamId, uid))) return { success: false, errMsg: 'Permission Denied' };
        const userRes = await db.collection('users').where({ uid }).field({ 'profile.nickName': true }).get();
        await db.collection('team_notices').add({ data: { teamId, content: content.trim(), authorUid: uid, authorName: userRes.data[0]?.profile?.nickName || 'Commander', createTime: db.serverDate() } });
        return { success: true };
    } catch (e) { return safeError('addTeamNotice', e); }
};

const getTeamNotices = async (event) => {
    const { teamId } = event;
    try {
        const res = await db.collection('team_notices').where({ teamId }).orderBy('createTime', 'desc').limit(20).get();
        return { success: true, data: res.data };
    } catch (e) { return safeError('getTeamNotices', e); }
};

const deleteTeamNotice = async (event) => {
    const { noticeId } = event;
    const wxContext = cloud.getWXContext();
    try {
        const uid = getUid();
        const noticeRes = await db.collection('team_notices').doc(noticeId).get();
        const notice = noticeRes.data;
        const canDelete = (notice.authorUid === uid) || (await checkTeamRole(notice.teamId, uid));
        if (!canDelete) return { success: false, errMsg: 'Denied' };
        await db.collection('team_notices').doc(noticeId).remove();
        return { success: true };
    } catch (e) { return safeError('deleteTeamNotice', e); }
};

const addTeamDiscussion = async (event) => {
    const { teamId, content } = event;
    const wxContext = cloud.getWXContext();
    try {
        const uid = getUid();
        if (!(await checkTeamRole(teamId, uid, ['COMMANDER', 'COACH', 'PLAYER', 'GUEST']))) return { success: false, errMsg: 'Denied' };
        const userRes = await db.collection('users').where({ uid }).field({ 'profile': 1 }).get();
        const p = userRes.data[0]?.profile || {};
        await db.collection('team_discussions').add({ data: { teamId, content: content.trim(), authorUid: uid, authorName: p.nickName || 'User', authorAvatar: p.avatarUrl || '', createTime: db.serverDate() } });
        return { success: true };
    } catch (e) { return safeError('addTeamDiscussion', e); }
};

const getTeamDiscussions = async (event) => {
    const { teamId } = event;
    try {
        const res = await db.collection('team_discussions').where({ teamId }).orderBy('createTime', 'desc').limit(50).get();
        const list = await convertCloudUrls(cloud, res.data, 'authorAvatar');
        return { success: true, data: list };
    } catch (e) { return safeError('getTeamDiscussions', e); }
};

const deleteTeamDiscussion = async (event) => {
    const { discussionId } = event;
    const wxContext = cloud.getWXContext();
    try {
        const uid = getUid();
        const discRes = await db.collection('team_discussions').doc(discussionId).get();
        const canDelete = (discRes.data.authorUid === uid) || (await checkTeamRole(discRes.data.teamId, uid));
        if (!canDelete) return { success: false, errMsg: 'Denied' };
        await db.collection('team_discussions').doc(discussionId).remove();
        return { success: true };
    } catch (e) { return safeError('deleteTeamDiscussion', e); }
};

module.exports = { addTeamNotice, getTeamNotices, deleteTeamNotice, addTeamDiscussion, getTeamDiscussions, deleteTeamDiscussion };