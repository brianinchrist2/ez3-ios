/**
 * File Name: core.js
 * File Path: cloudfunctions/endzoneFunctions/controllers/team/core.js
 * Version: v 2.18.0
 * Version Notes: 修正球队唯一性标识：省/市 + 球队名 + 级别 三者共同构成唯一标识，级别不同视为不同球队。
 */
const { cloud, db, _, $ } = require('../../utils/db');
const { checkTeamRole, getLevelConfig, isAccountActive, safeError, generateRequestId, normalizeLevel, generateCode } = require('../../utils/helpers');
const { convertCloudUrls } = require('../../utils/url-helper');
const { syncFileToR2, syncFileToR2Now } = require('../../utils/sync-helper');

const ERR = require('../../utils/error-codes');
const messageCtrl = require('../message');
const PermissionService = require('../../utils/PermissionService');

const permissionService = new PermissionService();

/**
 * 创建球队
 */
const createTeam = async (event) => {
  const { name, city, province, level } = event;
  const wxContext = cloud.getWXContext();
  if (!name) return { success: false, errCode: ERR.MISSING_PARAMS };
  const teamName = name.trim();

  try {
    const uid = wxContext.UID;
    const requestId = generateRequestId(uid, 'team.create');
    let reserved = false;
    let confirmed = false;
    let reservedFeatureId = null;
    
    // 1. 获取用户文档
    const userRes = await db.collection('users').where({ uid }).get();
    const userDoc = userRes.data[0];
    if (!userDoc) return { success: false, errCode: ERR.USER_NOT_FOUND };
    
    const userLevel = normalizeLevel(userDoc.account_level, userDoc.end_date);

    // 2. 核心限额逻辑 (90-day Lock Penalty for BASIC)
    if (userLevel === 'BASIC') {
        const lastLockTime = userDoc?.last_team_lock_time;
        if (lastLockTime) {
            const config = await getLevelConfig();
            const penaltyDays = config.team_rules.lock_penalty_days;
            const lockDate = new Date(lastLockTime);
            const now = new Date();
            const diffDays = (now - lockDate) / (1000 * 3600 * 24);
            
            if (diffDays < penaltyDays) {
                return { 
                    success: false, 
                    errCode: ERR.LIMIT_REACHED, 
                    errMsg: `Cannot create team. A previous team was locked less than ${penaltyDays} days ago.` 
                };
            }
        }
    }

    // 3. 确定创建球队类型与预占配额
    let newTeamType = 'TEMPORARY';
    let newExpireAt = null;

    if (userLevel === 'TEAM' || userLevel === 'CLUB') {
        // 尝试预占正式球队配额
        const reserveOfficial = await permissionService.reserve(uid, 'FEAT_TEAM_OFFICIAL', 1, {
            requestId,
            resourceType: 'TEAM'
        });
        
        if (reserveOfficial.allowed) {
            newTeamType = 'OFFICIAL';
            reserved = true;
            reservedFeatureId = 'FEAT_TEAM_OFFICIAL';
        } else if (userLevel === 'TEAM') {
            // TEAM 级别正式配额满，尝试预占临时配额
            const reserveTemp = await permissionService.reserve(uid, 'FEAT_TEAM_TEMP', 1, {
                requestId,
                resourceType: 'TEAM'
            });
            if (reserveTemp.allowed) {
                newTeamType = 'TEMPORARY';
                reserved = true;
                reservedFeatureId = 'FEAT_TEAM_TEMP';
            } else {
                return reserveOfficial.toErrorResponse(); // 返回正式配额满的错误
            }
        } else {
            // CLUB 级别正式配额满 (极少见)
            return reserveOfficial.toErrorResponse();
        }
    } else {
        // BASIC / TRIAL: 仅尝试预占临时配额
        const reserveTemp = await permissionService.reserve(uid, 'FEAT_TEAM_TEMP', 1, {
            requestId,
            resourceType: 'TEAM'
        });
        if (!reserveTemp.allowed) return reserveTemp.toErrorResponse();
        newTeamType = 'TEMPORARY';
        reserved = true;
        reservedFeatureId = 'FEAT_TEAM_TEMP';
    }

    // 设置过期时间 (临时球队 25 天)
    if (newTeamType === 'TEMPORARY') {
        newExpireAt = new Date();
        newExpireAt.setDate(newExpireAt.getDate() + 25);
    }

    try {
        // 4. 重名检查 (省/州 + 市/县 + 球队名 + 级别 = 唯一标识)
        const nameCheck = await db.collection('teams').where({
            name: teamName,
            province: province || '',
            city: city || '',
            level: level || ''
        }).count();
        if (nameCheck.total > 0) {
            throw { isBusinessError: true, errCode: ERR.NAME_TAKEN, errMsg: 'Team already exists' };
        }
        
        // 5. 生成唯一邀请码
        let inviteCode = '';
        let codeExists = true;
        let attempts = 0;
        while (codeExists) {
            if (++attempts > 20) throw new Error('inviteCode generation failed after 20 attempts');
            inviteCode = generateCode(4);
            const codeCheck = await db.collection('teams').where({ inviteCode }).count();
            if (codeCheck.total === 0) codeExists = false;
        }

        // 6. 入库
        const teamRes = await db.collection('teams').add({
          data: {
            name: teamName,
            commanderUid: uid,
            logoUrl: '',
            desc: '',
            province: province || '',
            city: city || '',
            level: level || '',
            type: newTeamType,
            status: 'NORMAL',
            expireAt: newExpireAt,
            inviteCode,
            createTime: db.serverDate(),
            updateTime: db.serverDate(),
            dissolveRequest: null
          }
        });
        
        const teamId = teamRes._id;
        await db.collection('team_members').add({
          data: { 
              teamId: teamId, 
              uid: uid, 
              role: 'COMMANDER', 
              type: 'OFFICIAL', 
              joinTime: db.serverDate() 
          }
        });

        // 6. 确认配额
        const confirmResult = await permissionService.confirm(requestId, uid, { resourceId: teamId });
        if (!confirmResult.success) {
            console.error('[createTeam] quota confirm failed', { requestId, teamId });
            // 如果确认失败，理论上需要回滚，但资源已创建。
            // 策略：回滚配额并标记资源为失败？
            // 按照 Phase 1 策略：先确认配额，再认为成功。
            await permissionService.rollback(requestId, uid);
            throw { isBusinessError: true, errCode: ERR.LIMIT_REACHED, errMsg: 'Quota confirm failed' };
        }
        confirmed = true;
        
        return { success: true, teamId: teamId, type: newTeamType, requestId };
    } catch (e) {
        if (reserved && !confirmed) {
            await permissionService.rollback(requestId, uid);
        }
        if (e.isBusinessError) return { success: false, errCode: e.errCode, errMsg: e.errMsg };
        throw e;
    }
  } catch (e) { 
    return safeError('createTeam', e); 
  }
};

/**
 * 申请或直接转为正式球队
 */
const applyForOfficial = async (event) => {
    const { teamId } = event;
    const wxContext = cloud.getWXContext();
    try {
        const uid = wxContext.UID;
        const requestId = generateRequestId(uid, `team.apply.${teamId}`);
        
        // 1. 获取球队资料
        const teamRes = await db.collection('teams').doc(teamId).get();
        const team = teamRes.data;
        if (!team) return { success: false, errCode: ERR.NOT_FOUND };
        if (team.commanderUid !== uid) return { success: false, errCode: ERR.PERMISSION_DENIED };
        if (team.type === 'OFFICIAL') return { success: false, errMsg: 'ALREADY_OFFICIAL' };

        // 2. 检查是否有权转正 (名额预占)
        const reserveResult = await permissionService.reserve(uid, 'FEAT_TEAM_OFFICIAL', 1, {
            requestId,
            resourceType: 'TEAM'
        });

        if (reserveResult.allowed) {
            // 有名额 -> 直接转正
            try {
                await db.collection('teams').doc(teamId).update({
                    data: {
                        type: 'OFFICIAL',
                        status: 'NORMAL',
                        expireAt: _.remove(), // 移除过期时间
                        updateTime: db.serverDate()
                    }
                });

                // 确认新配额
                await permissionService.confirm(requestId, uid, { resourceId: teamId });

                // [Consistency] 释放旧的临时名额 (如果有)
                if (team.type === 'TEMPORARY') {
                    await db.collection('users').where({ uid }).update({
                        data: { 'quota.FEAT_TEAM_TEMP': _.inc(-1) }
                    });
                }

                return { success: true, mode: 'DIRECT', msg: 'Converted to Official Team', requestId };
            } catch (err) {
                await permissionService.rollback(requestId, uid);
                throw err;
            }
        } else {
            // 无名额或权限不足 -> 走申请流程 (顺延7天)
            // 此时不需要 reserve，因为 PENDING_OFFICIAL 不占正式名额 (或者由设计决定)
            const currentExpire = team.expireAt ? new Date(team.expireAt) : new Date();
            currentExpire.setDate(currentExpire.getDate() + 7);

            await db.collection('teams').doc(teamId).update({
                data: {
                    type: 'PENDING_OFFICIAL',
                    expireAt: currentExpire,
                    applicationDate: db.serverDate(),
                    updateTime: db.serverDate()
                }
            });
            return { success: true, mode: 'PENDING', msg: 'Application Submitted' };
        }
    } catch (e) { return safeError('applyForOfficial', e); }
};

/**
 * 更新球队基本信息
 */
const updateTeam = async (event) => {
    const { teamId, name, logoUrl, desc, province, city, level, dissolveRequest } = event;
    const wxContext = cloud.getWXContext();
    if (!teamId) return { success: false, errCode: ERR.MISSING_PARAMS };

    try {
        const uid = wxContext.UID;
        const teamRes = await db.collection('teams').doc(teamId).get();

        if (teamRes.data.commanderUid !== uid) return { success: false, errCode: ERR.PERMISSION_DENIED };

        const updateData = { updateTime: db.serverDate() };
        if (name !== undefined) updateData.name = name.trim();
        if (logoUrl !== undefined) updateData.logoUrl = logoUrl;
        if (desc !== undefined) updateData.desc = desc;
        if (province !== undefined) updateData.province = province;
        if (city !== undefined) updateData.city = city;
        if (level !== undefined) updateData.level = level;

        // 重名检查: 省/州 + 市/县 + 球队名 + 级别 = 唯一标识
        // Only check if any of the key fields changed
        const checkName     = updateData.name     ?? teamRes.data.name;
        const checkProvince = updateData.province ?? teamRes.data.province ?? '';
        const checkCity     = updateData.city     ?? teamRes.data.city     ?? '';
        const checkLevel    = updateData.level    ?? teamRes.data.level    ?? '';
        const existing = await db.collection('teams').where({
            name: checkName,
            province: checkProvince,
            city: checkCity,
            level: checkLevel
        }).get();
        if (existing.data.length > 0 && existing.data[0]._id !== teamId) {
            return {
                success: false,
                errCode: ERR.NAME_TAKEN,
                errMsg: 'A team with the same location, name and level already exists'
            };
        }

        if (dissolveRequest === null) updateData.dissolveRequest = null;

        if (logoUrl && typeof logoUrl === 'string' && !logoUrl.startsWith('http')) {
            try {
                await syncFileToR2Now(logoUrl, undefined, { strictCleanup: false });
            } catch (e) {
                return { success: false, errCode: ERR.SYSTEM_ERROR, errMsg: 'Team logo sync failed' };
            }
        }

        await db.collection('teams').doc(teamId).update({ data: updateData });
        return { success: true };
    } catch (e) {
        return safeError('updateTeam', e);
    }
};

/**
 * 获取我加入的球队列表
 */
const getMyTeams = async (event) => {
  const wxContext = cloud.getWXContext();
  try {
    const uid = wxContext.UID;
    
    // 1. 获取用户等级信息用于前端判断
    const [userRes, config] = await Promise.all([
        db.collection('users').where({ uid }).field({ account_level: true, end_date: true }).get(),
        getLevelConfig()
    ]);
    const userDoc = userRes.data[0];
    const userLevel = normalizeLevel(userDoc?.account_level || 'BASIC', userDoc?.end_date);

    const list = await db.collection('team_members').aggregate()
        .match({ uid: uid })
        .lookup({ 
            from: 'teams', 
            localField: 'teamId', 
            foreignField: '_id', 
            as: 'teamInfo' 
        })
        .match({ 'teamInfo.0': _.exists(true) })
        .project({
            teamId: 1,
            role: 1,
            joinTime: 1,
            memberStatus: '$status',
            teamName: $.arrayElemAt(['$teamInfo.name', 0]),
            teamType: $.arrayElemAt(['$teamInfo.type', 0]),
            teamStatus: $.arrayElemAt(['$teamInfo.status', 0]),
            expireAt: $.arrayElemAt(['$teamInfo.expireAt', 0]),
            province: $.arrayElemAt(['$teamInfo.province', 0]),
            city: $.arrayElemAt(['$teamInfo.city', 0]),
            level: $.arrayElemAt(['$teamInfo.level', 0]),
            logoUrl: $.arrayElemAt(['$teamInfo.logoUrl', 0]),
            dissolveActive: $.cond({
                if: $.arrayElemAt(['$teamInfo.dissolveRequest', 0]),
                then: true,
                else: false
            })
        })
        .sort({ joinTime: -1 })
        .end();
    
    const teams = await convertCloudUrls(cloud, list.list, 'logoUrl');

    // [Lazy Sync] Background migrate team logos to R2
    list.list.forEach(team => {
        const logo = team.logoUrl;
        if (logo && !logo.startsWith('http')) {
            syncFileToR2(logo, undefined, { autoCleanup: true }).catch(e => console.warn('[SYNC] getMyTeams logo:', e.message));
        }
    });

    // 2. 计算是否允许创建新球队
    const myOwnedTeams = teams.filter(t => t.role === 'COMMANDER');
    
    const officialCount = myOwnedTeams.filter(t => t.teamType === 'OFFICIAL').length;
    const tempCount = myOwnedTeams.filter(t => t.teamType === 'TEMPORARY').length;
    
    const officialLimit = config.rights[userLevel]?.maxTeams || 0;
    const tempLimit = config.rights[userLevel]?.maxTempTeams || 0;

    let canCreate = false;
    if (userLevel === 'TEAM' || userLevel === 'CLUB') {
        if (officialCount < officialLimit || tempCount < tempLimit) {
            canCreate = true;
        }
    } else {
        // BASIC / TRIAL: temp teams only
        if (tempCount < tempLimit) {
            canCreate = true;
        }
    }

    return { 
        success: true, 
        data: teams, 
        meta: {
            userLevel,
            canCreate,
            counts: { official: officialCount, temp: tempCount }
        }
    };
  } catch (e) { 
    return safeError('getMyTeams', e); 
  }
};

/**
 * 获取特定球队资料
 */
const getTeamInfo = async (event) => {
    const { teamId } = event;
    if (!teamId) return { success: false, errMsg: 'Missing teamId' };
    const uid = cloud.getWXContext().UID;  // moved here, consistent with other handlers
    try {
        const res = await db.collection('teams').doc(teamId).get();
        const [teamData] = await convertCloudUrls(cloud, [res.data], 'logoUrl');

        // [Lazy Sync] Background migrate logo to R2
        const logo = res.data.logoUrl;
        if (logo && !logo.startsWith('http')) {
            syncFileToR2(logo, undefined, { autoCleanup: true }).catch(e => console.warn('[SYNC] getTeamInfo logo:', e.message));
        }

        // [Lazy Backfill] Generate inviteCode for legacy teams that don't have one
        if (!teamData.inviteCode) {
            let inviteCode = '';
            let codeExists = true;
            let attempts = 0;
            while (codeExists) {
                if (++attempts > 20) throw new Error('inviteCode generation failed after 20 attempts');
                inviteCode = generateCode(4);
                const codeCheck = await db.collection('teams').where({ inviteCode }).count();
                if (codeCheck.total === 0) codeExists = false;
            }
            await db.collection('teams').doc(teamId).update({ data: { inviteCode } });
            teamData.inviteCode = inviteCode;
        }

        // NOTE: Role check MUST come after backfill — both paths set teamData.inviteCode before this point
        // Only expose inviteCode to COMMANDER or COACH
        const memberRes = await db.collection('team_members').where({ teamId, uid }).get();
        const member = memberRes.data[0];
        if (!member || (member.role !== 'COMMANDER' && member.role !== 'COACH')) {
            delete teamData.inviteCode;
        }

        return { success: true, data: teamData };
    } catch (e) { return safeError('getTeamInfo', e); }
};

/**
 * 发起解散球队申请
 */
const requestDissolveTeam = async (event) => {
    const { teamId } = event;
    const wxContext = cloud.getWXContext();
    try {
        const uid = wxContext.UID;
        const teamRes = await db.collection('teams').doc(teamId).get();
        
        if (teamRes.data.commanderUid !== uid) return { success: false, errMsg: 'Only Commander' };

        const membersRes = await db.collection('team_members').where({
            teamId: teamId,
            role: _.neq('GUEST')
        }).get();
        const memberUids = membersRes.data.map(m => m.uid);

        const dissolveData = {
            requesterUid: uid,
            totalRequired: memberUids.length,
            confirmedUids: [],
            confirmedCount: 0, 
            canExecute: false,
            createTime: db.serverDate()
        };

        await db.collection('teams').doc(teamId).update({
            data: {
                dissolveRequest: _.set(dissolveData)
            }
        });

        const teamName = teamRes.data.name;
        for (const targetUid of memberUids) {
            await messageCtrl.sendMessage({
                toUid: targetUid,
                msgType: 'TEAM_DISSOLVE_CONFIRM',
                title: 'Team Dissolve Confirmation',
                content: '', 
                payload: { teamId, teamName }
            });
        }

        return { success: true };
    } catch (e) { return safeError('requestDissolveTeam', e); }
};

/**
 * 撤销解散请求
 */
const revokeDissolveTeam = async (event) => {
    const { teamId } = event;
    const wxContext = cloud.getWXContext();
    try {
        const uid = wxContext.UID;
        const teamRes = await db.collection('teams').doc(teamId).get();
        if (teamRes.data.commanderUid !== uid) return { success: false, errMsg: 'Only Commander' };

        await db.collection('teams').doc(teamId).update({ data: { dissolveRequest: null } });

        await db.collection('messages').where({
            'payload.teamId': teamId,
            type: 'TEAM_DISSOLVE_CONFIRM',
            actionStatus: 'PENDING'
        }).update({
            data: { actionStatus: 'REVOKED', status: 'ARCHIVED' }
        });

        const membersRes = await db.collection('team_members').where({ teamId, role: _.neq('GUEST') }).get();
        const teamName = teamRes.data.name;
        for (const m of membersRes.data) {
            if (m.uid === uid) continue; 
            await messageCtrl.sendMessage({
                toUid: m.uid,
                msgType: 'TEAM_DISSOLVE_REVOKED',
                title: 'Dissolve Revoked',
                content: '', 
                payload: { teamId, teamName }
            });
        }

        return { success: true };
    } catch (e) { return safeError('revokeDissolveTeam', e); }
};

/**
 * 确认解散 (队员或领队点击确认函)
 */
const confirmDissolveTeam = async (event) => {
    const { teamId, messageId } = event;
    const wxContext = cloud.getWXContext();
    try {
        const uid = wxContext.UID;
        const teamRes = await db.collection('teams').doc(teamId).get();
        const request = teamRes.data.dissolveRequest;
        
        if (!request) return { success: false, errMsg: 'No active dissolution request' };
        
        if (request.confirmedUids.includes(uid)) return { success: true };

        const newConfirmedUids = [...request.confirmedUids, uid];
        const newConfirmedCount = newConfirmedUids.length;
        const canExecute = newConfirmedCount >= request.totalRequired;

        await db.collection('teams').doc(teamId).update({
            data: { 
                'dissolveRequest.confirmedUids': newConfirmedUids,
                'dissolveRequest.confirmedCount': newConfirmedCount,
                'dissolveRequest.canExecute': canExecute,
                updateTime: db.serverDate()
            }
        });

        if (messageId) {
            await db.collection('messages').doc(messageId).update({ 
                data: { 
                    actionStatus: 'ACCEPTED', 
                    status: 'ARCHIVED'
                } 
            });
        }
        
        return { success: true };
    } catch (e) { return safeError('confirmDissolveTeam', e); }
};

/**
 * 执行最终物理解散 (彻底删除)
 */
const executeDissolveTeam = async (event) => {
    const { teamId } = event;
    const wxContext = cloud.getWXContext();
    try {
        const uid = wxContext.UID;
        const teamRes = await db.collection('teams').doc(teamId).get();
        const team = teamRes.data;
        const request = team?.dissolveRequest;

        if (!team || !request || !request.canExecute || team.commanderUid !== uid) {
            return { success: false, errMsg: 'Safety condition not met (all members must confirm first)' };
        }

        const teamType = team.type;

        await Promise.all([
            db.collection('team_members').where({ teamId }).remove(),
            db.collection('team_library').where({ teamId }).remove(),
            db.collection('team_folders').where({ teamId }).remove(),
            db.collection('team_trainings').where({ teamId }).remove(),
            db.collection('team_tournaments').where({ teamId }).remove(),
            db.collection('team_notices').where({ teamId }).remove(),
            db.collection('team_discussions').where({ teamId }).remove(),
            db.collection('team_tactic_comments').where({ teamId }).remove(),
            db.collection('teams').doc(teamId).remove() 
        ]);

        // 释放配额
        const featureId = teamType === 'OFFICIAL' ? 'FEAT_TEAM_OFFICIAL' : (teamType === 'TEMPORARY' ? 'FEAT_TEAM_TEMP' : null);
        if (featureId) {
            await db.collection('users').where({ uid }).update({
                data: { [`quota.${featureId}`]: _.inc(-1) }
            });
        }

        return { success: true };
    } catch (e) { return safeError('executeDissolveTeam', e); }
};


module.exports = {
  createTeam, updateTeam, getTeamInfo, getMyTeams, applyForOfficial,
  requestDissolveTeam, revokeDissolveTeam, confirmDissolveTeam, executeDissolveTeam
};
