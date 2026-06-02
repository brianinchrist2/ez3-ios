/**
 * File Name: member.js
 * File Path: cloudfunctions/endzoneFunctions/controllers/team/member.js
 * Version: v 1.3.0
 * Version Notes:
 * 1. [I18n Refactor] inviteMember：移除发送邀请消息时的硬编码 English content。
 * 2. [I18n Refactor] 配合前端 ez-messages.js v1.16.0，仅传输必要的 Payload 元数据。
 * 3. [Refactor] Use unified generateCode from helpers.js.
 * 4. [Feature] joinTeamByCode: find team by inviteCode, insert PENDING member.
 * 5. [Feature] approveJoinRequest / rejectJoinRequest for COMMANDER/COACH.
 * 6. [Feature] getTeamMembers: status field added (legacy rows default to ACTIVE).
 * 7. [Cleanup] Remove dead generateTeamInviteCode and old team_invites-based joinTeamByCode.
 */
const { cloud, db, _, $ } = require('../../utils/db');
const { getUid, getLevelConfig, safeError } = require('../../utils/helpers');
const ERR = require('../../utils/error-codes');
const { convertCloudUrls } = require('../../utils/url-helper');
const messageCtrl = require('../message');
const maintenanceCtrl = require('./maintenance');


// 邀请成员 (重构：移除硬编码 content)
const inviteMember = async (event) => {
    const { teamId, targetUsername } = event;
    const wxContext = cloud.getWXContext();
    if (!teamId || !targetUsername) return { success: false, errMsg: 'Missing params' };

    try {
        const uid = getUid();

        const myRoleRes = await db.collection('team_members').where({
            teamId: teamId,
            uid: uid,
            role: _.in(['COMMANDER', 'COACH'])
        }).get();
        if (myRoleRes.data.length === 0) return { success: false, errMsg: 'Permission Denied' };

        const myProfileRes = await db.collection('users').where({ uid }).field({'profile.nickName':true}).get();
        const senderName = myProfileRes.data[0]?.profile?.nickName || 'Someone';

        const targetRes = await db.collection('users').where({ username: targetUsername }).get();
        if (targetRes.data.length === 0) return { success: false, errMsg: 'User not found' };

        const targetUser = targetRes.data[0];
        if (targetUser.uid === uid) return { success: false, errMsg: 'Cannot invite yourself' };

        const existRes = await db.collection('team_members').where({ teamId: teamId, uid: targetUser.uid }).count();
        if (existRes.total > 0) return { success: false, errMsg: 'User already in team' };

        const teamRes = await db.collection('teams').doc(teamId).get();
        const teamName = teamRes.data.name;

        // [Modified] 国际化重写
        await messageCtrl.sendMessage({
            toUid: targetUser.uid,
            type: 'TEAM_INVITE',
            title: 'Team Invitation',
            content: '', // 彻底移除硬编码文本
            payload: { teamId: teamId, teamName: teamName, inviterName: senderName }
        });

        if (myProfileRes.data.length > 0) {
            await db.collection('users').doc(myProfileRes.data[0]._id).update({
                data: { 'stats.inviteCount': _.inc(1) }
            });
        }

        return { success: true };
    } catch (e) {
        return safeError('inviteMember', e);
    }
};

const acceptInvite = async (event) => {
    const { messageId } = event;
    const wxContext = cloud.getWXContext();    try {
        const uid = getUid();
        const msgRes = await db.collection('messages').doc(messageId).get();
        const msg = msgRes.data;

        if (msg.toUid !== uid) return { success: false, errMsg: 'Permission denied' };
        if (msg.type !== 'TEAM_INVITE') return { success: false, errMsg: 'Invalid message type' };
        if (msg.actionStatus !== 'PENDING') return { success: false, errMsg: 'Invite expired' };

        const teamId = msg.payload.teamId;
        const existRes = await db.collection('team_members').where({ teamId: teamId, uid: uid }).count();

        if (existRes.total === 0) {
            // [Rule 3.1 Check] 20-day Kick Cooldown
            const userDoc = (await db.collection('users').where({ uid }).get()).data[0];
            if (userDoc?.account_level === 'BASIC') {
                const config = await getLevelConfig();
                const cooldownDays = config.team_rules.kick_rejoin_days;

                const kickHistory = await db.collection('team_kick_history').where({
                    teamId: teamId,
                    uid: uid
                }).orderBy('kickTime', 'desc').limit(1).get();

                if (kickHistory.data.length > 0) {
                    const kickTime = new Date(kickHistory.data[0].kickTime);
                    const now = new Date();
                    const diffDays = (now - kickTime) / (1000 * 3600 * 24);

                    if (diffDays < cooldownDays) {
                        return {
                            success: false,
                            errMsg: `Cooldown active: Cannot rejoin for ${Math.ceil(cooldownDays - diffDays)} more days (Basic Plan).`
                        };
                    }
                }
            }

            await db.collection('team_members').add({
                data: {
                    teamId: teamId,
                    uid: uid,
                    role: 'PLAYER',
                    type: 'OFFICIAL',
                    joinTime: db.serverDate()
                }
            });
        }

        await db.collection('messages').doc(messageId).update({
            data: { actionStatus: 'ACCEPTED', status: 'ARCHIVED' }
        });

        // [Rule 2 Check] Auto-Promotion Trigger
        await maintenanceCtrl.checkTeamStatus(teamId);

        return { success: true };
    } catch (e) {
        return safeError('acceptInvite', e);
    }
};

const getTeamMembers = async (event) => {
  const { teamId } = event;
  if (!teamId) return { success: false, errMsg: 'Missing teamId' };
  try {
    const list = await db.collection('team_members').aggregate()
        .match({ teamId: teamId })
        .lookup({ from: 'users', localField: 'uid', foreignField: 'uid', as: 'userInfo' })
        .project({
            uid: 1,
            role: 1,
            joinTime: 1,
            status: $.ifNull(['$status', 'ACTIVE']),
            jerseyNumber: $.ifNull(['$jerseyNumber', null]),
            nickName: $.arrayElemAt(['$userInfo.profile.nickName', 0]),
            avatarUrl: $.arrayElemAt(['$userInfo.profile.avatarUrl', 0]),
            username: $.arrayElemAt(['$userInfo.username', 0])
        })
        .sort({ role: 1, status: 1 })
        .end();

    const members = await convertCloudUrls(cloud, list.list, 'avatarUrl');

    return { success: true, data: members };
  } catch (e) {
    return safeError('getTeamMembers', e);
  }
};

const removeTeamMember = async (event) => {
    const { teamId, targetUid } = event;
    const wxContext = cloud.getWXContext();
    if (!teamId || !targetUid) return { success: false, errMsg: 'Missing params' };

    try {
        const reqUid = getUid();
        if (reqUid === targetUid) return { success: false, errMsg: 'Cannot remove self' };

        const reqMemberRes = await db.collection('team_members').where({ teamId, uid: reqUid }).get();
        if (reqMemberRes.data.length === 0) return { success: false, errMsg: 'Permission Denied' };
        const reqRole = reqMemberRes.data[0].role;

        const targetMemberRes = await db.collection('team_members').where({ teamId, uid: targetUid }).get();
        if (targetMemberRes.data.length === 0) return { success: false, errMsg: 'Target not in team' };
        const targetRole = targetMemberRes.data[0].role;

        let canRemove = false;
        if (reqRole === 'COMMANDER') {
            canRemove = true;
        } else if (reqRole === 'COACH') {
            if (targetRole === 'PLAYER' || targetRole === 'GUEST') {
                canRemove = true;
            }
        }
        if (!canRemove) return { success: false, errMsg: 'Role permission denied' };

        await db.collection('team_members').where({ teamId, uid: targetUid }).remove();
        return { success: true };
    } catch(e) {
        return safeError('removeTeamMember', e);
    }
};

const updateMemberRole = async (event) => {
    const { teamId, targetUid, newRole } = event;
    const wxContext = cloud.getWXContext();
    const ALLOWED_ROLES = ['COMMANDER', 'COACH', 'PLAYER', 'GUEST'];

    if (!teamId || !targetUid || !newRole) return { success: false, errMsg: 'Missing params' };
    if (!ALLOWED_ROLES.includes(newRole)) return { success: false, errMsg: 'Invalid role' };

    try {
        const reqUid = getUid();

        const commanderCheck = await db.collection('team_members').where({
            teamId, uid: reqUid, role: 'COMMANDER'
        }).count();

        if (commanderCheck.total === 0) return { success: false, errMsg: 'Permission Denied: Only Commander' };

        const targetCheck = await db.collection('team_members').where({ teamId, uid: targetUid }).count();
        if (targetCheck.total === 0) return { success: false, errMsg: 'Target user not in team' };

        if (reqUid === targetUid) return { success: false, errMsg: 'Cannot change your own role directly' };

        if (newRole === 'COMMANDER') {
            await db.collection('team_members').where({ teamId, uid: reqUid }).update({
                data: { role: 'COACH' }
            });
            await db.collection('team_members').where({ teamId, uid: targetUid }).update({
                data: { role: 'COMMANDER' }
            });
            await db.collection('teams').doc(teamId).update({
                data: { commanderUid: targetUid }
            });
            return { success: true, action: 'TRANSFERRED' };
        } else {
            const res = await db.collection('team_members').where({ teamId, uid: targetUid }).update({
                data: { role: newRole }
            });
            return { success: true };
        }
    } catch (e) {
        return safeError('updateMemberRole', e);
    }
};

const joinTeamByCode = async (event) => {
    const uid = getUid();
    const code = (event.code || '').trim().toLowerCase();
    if (!code) return { success: false, errMsg: 'MISSING_CODE' };

    try {
        const inviteRes = await db.collection('teams').where({ inviteCode: code }).get();
        if (inviteRes.data.length === 0) {
            return { success: false, errCode: ERR.NOT_FOUND, errMsg: 'INVALID_CODE' };
        }

        const { _id: teamId, name: teamName } = inviteRes.data[0];

        const existMember = await db.collection('team_members').where({ teamId, uid }).get();
        if (existMember.data.length > 0) {
            const row = existMember.data[0];
            const status = row.status || 'ACTIVE';
            if (status === 'PENDING') {
                return { success: false, errMsg: 'ALREADY_PENDING' };
            }
            return { success: false, errMsg: 'ALREADY_IN_TEAM' };
        }

        // [Intentional] Kick cooldown only applies to BASIC accounts, matching acceptInvite behavior.
        // TEAM/CLUB accounts may rejoin immediately after kick by design.
        // [Rule 3.1 Check] 20-day Kick Cooldown
        const userDoc = (await db.collection('users').where({ uid }).get()).data[0];
        if (userDoc?.account_level === 'BASIC') {
            const config = await getLevelConfig();
            const cooldownDays = config.team_rules.kick_rejoin_days;

            const kickHistory = await db.collection('team_kick_history').where({
                teamId: teamId,
                uid: uid
            }).orderBy('kickTime', 'desc').limit(1).get();

            if (kickHistory.data.length > 0) {
                const kickTime = new Date(kickHistory.data[0].kickTime);
                const now = new Date();
                const diffDays = (now - kickTime) / (1000 * 3600 * 24);

                if (diffDays < cooldownDays) {
                    return {
                        success: false,
                        errMsg: `Cooldown active: Cannot rejoin for ${Math.ceil(cooldownDays - diffDays)} more days (Basic Plan).`
                    };
                }
            }
        }

        await db.collection('team_members').add({
            data: {
                teamId,
                uid,
                role: 'PLAYER',
                type: 'OFFICIAL',
                status: 'PENDING',
                joinTime: db.serverDate()
            }
        });

        return { success: true, teamName, teamId, status: 'PENDING' };

    } catch (e) {
        return safeError('joinTeamByCode', e);
    }
};

const approveJoinRequest = async (event) => {
    const { teamId, targetUid } = event;
    if (!teamId || !targetUid) return { success: false, errCode: ERR.MISSING_PARAMS, errMsg: 'MISSING_PARAMS' };

    try {
        const uid = getUid();

        const roleRes = await db.collection('team_members').where({
            teamId,
            uid,
            role: _.in(['COMMANDER', 'COACH'])
        }).count();
        if (roleRes.total === 0) return { success: false, errCode: ERR.PERMISSION_DENIED };

        const result = await db.collection('team_members').where({
            teamId,
            uid: targetUid,
            status: 'PENDING'
        }).update({ data: { status: 'ACTIVE' } });

        if (result.stats.updated === 0) {
            return { success: false, errMsg: 'NOT_PENDING' };
        }

        await maintenanceCtrl.checkTeamStatus(teamId);

        return { success: true };

    } catch (e) {
        return safeError('approveJoinRequest', e);
    }
};

const rejectJoinRequest = async (event) => {
    const { teamId, targetUid } = event;
    if (!teamId || !targetUid) return { success: false, errCode: ERR.MISSING_PARAMS, errMsg: 'MISSING_PARAMS' };

    try {
        const uid = getUid();

        const roleRes = await db.collection('team_members').where({
            teamId,
            uid,
            role: _.in(['COMMANDER', 'COACH'])
        }).count();
        if (roleRes.total === 0) return { success: false, errCode: ERR.PERMISSION_DENIED };

        const result = await db.collection('team_members').where({
            teamId,
            uid: targetUid,
            status: 'PENDING'
        }).remove();

        if (result.stats.removed === 0) {
            return { success: false, errMsg: 'NOT_PENDING' };
        }

        // [By design] Rejection is silent — no notification sent to the applicant.
        // The applicant's pending state simply disappears from their team list view.
        return { success: true };

    } catch (e) {
        return safeError('rejectJoinRequest', e);
    }
};

const updateJerseyNumber = async (event) => {
    const { teamId, targetUid, jerseyNumber } = event;
    const wxContext = cloud.getWXContext();
    if (!teamId || !targetUid) return { success: false, errMsg: 'Missing params' };

    try {
        const reqUid = getUid();

        // Permission: caller must be COMMANDER or COACH of this team
        const roleRes = await db.collection('team_members').where({
            teamId,
            uid: reqUid,
            role: _.in(['COMMANDER', 'COACH'])
        }).count();
        if (roleRes.total === 0) return { success: false, errMsg: 'Permission Denied' };

        // Validate target is in team
        const targetRes = await db.collection('team_members').where({ teamId, uid: targetUid }).get();
        if (!targetRes.data || targetRes.data.length === 0) return { success: false, errMsg: 'Target not in team' };

        const targetMember = targetRes.data[0];

        // Unsetting: remove jerseyNumber field
        if (jerseyNumber == null) {
            await db.collection('team_members').doc(targetMember._id).update({
                data: { jerseyNumber: _.remove() }
            });
            return { success: true };
        }

        // Validate range
        const num = parseInt(jerseyNumber, 10);
        if (isNaN(num) || num < 1 || num > 99) {
            return { success: false, errMsg: 'Invalid jerseyNumber: must be 1-99' };
        }

        // Uniqueness check: no other member in this team already has this number
        const duplicateRes = await db.collection('team_members').where({
            teamId,
            jerseyNumber: num,
            uid: _.ne(targetUid) // Use .ne for high compatibility
        }).count();
        if (duplicateRes.total > 0) {
            return { success: false, errMsg: 'DUPLICATE: Jersey number already in use' };
        }

        // Persist
        await db.collection('team_members').doc(targetMember._id).update({
            data: { jerseyNumber: num }
        });
        return { success: true };

    } catch (e) {
        return safeError('updateJerseyNumber', e);
    }
};

module.exports = {
    inviteMember,
    acceptInvite,
    getTeamMembers,
    removeTeamMember,
    updateMemberRole,
    joinTeamByCode,
    approveJoinRequest,
    rejectJoinRequest,
    updateJerseyNumber
};
