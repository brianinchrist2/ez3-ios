/**
 * File Name: maintenance.js
 * File Path: cloudfunctions/endzoneFunctions/controllers/team/maintenance.js
 * Version: v 1.0.0
 * Description: Handles team lifecycle maintenance (expiration, locking, auto-promote, kicking).
 */
const { db, _ } = require('../../utils/db');
const { getUid, getLevelConfig, safeError, generateCode } = require('../../utils/helpers');
const messageCtrl = require('../message');

/**
 * Get team rules from feature_registry (single source of truth)
 */
const getRules = async () => {
    const config = await getLevelConfig();
    return config.team_rules;
};

/**
 * Check and update a single team's status (Expire/Lock/Promote)
 * @param {string} teamId 
 */
const checkTeamStatus = async (teamId) => {
    try {
        const teamRes = await db.collection('teams').doc(teamId).get();
        if (!teamRes.data) return;
        const team = teamRes.data;
        const rules = await getRules();
        const now = new Date();

        // 1. Check Expiration & Locking (Only for Temporary Teams)
        if (team.type === 'TEMPORARY' && team.status === 'NORMAL' && team.expireAt) {
            const expireDate = new Date(team.expireAt);
            
            // 1.1 Lock if expired
            if (now > expireDate) {
                const hash = generateCode(4, { uppercase: true });
                const newName = `${team.name}#${hash}`;
                
                await db.collection('teams').doc(teamId).update({
                    data: {
                        status: 'LOCKED',
                        name: newName,
                        lockedAt: db.serverDate(),
                        updateTime: db.serverDate()
                    }
                });

                // Mark commander's profile with lock time (for 90-day penalty)
                const commanderUid = team.uid || team.commanderUid;
                await db.collection('users').where({ uid: commanderUid }).update({
                    data: { last_team_lock_time: db.serverDate() }
                });

                console.log(`[Maintenance] Locked team ${teamId} (${team.name} -> ${newName})`);
                return; // Stop processing if locked
            }

            // 1.2 Send Warning (3 days before)
            const warningDate = new Date(expireDate.getTime() - (rules.warning_days * 24 * 3600 * 1000));
            if (now >= warningDate && !team.warningSent) {
                await db.collection('teams').doc(teamId).update({
                    data: { warningSent: true }
                });
                
                const commanderUid = team.uid || team.commanderUid;
                await messageCtrl.sendMessage({
                    toUid: commanderUid,
                    type: 'SYSTEM_NOTICE',
                    title: 'Team Expiration Warning',
                    content: `Your team "${team.name}" will expire in less than ${rules.warning_days} days.`,
                    payload: { teamId }
                });
            }
        }

        // 2. Auto-Promote to Official (If enough TEAM/CLUB members)
        if (team.type === 'TEMPORARY' && team.status === 'NORMAL') {
            const membersRes = await db.collection('team_members').where({ teamId }).get();
            const memberUids = membersRes.data.map(m => m.uid);

            if (memberUids.length > 0) {
                // Count TEAM/CLUB members (include PRO/ELITE for backward compatibility with old DB records)
                const prosCount = await db.collection('users').where({
                    uid: _.in(memberUids),
                    account_level: _.in(['PRO', 'ELITE', 'TEAM', 'CLUB'])
                }).count();

                if (prosCount.total >= rules.min_pros_for_official) {
                    await db.collection('teams').doc(teamId).update({
                        data: {
                            type: 'OFFICIAL',
                            expireAt: _.remove(), // Clear expiration
                            updateTime: db.serverDate()
                        }
                    });
                    console.log(`[Maintenance] Auto-promoted team ${teamId} to OFFICIAL`);
                    
                    const commanderUid = team.uid || team.commanderUid;
                    await messageCtrl.sendMessage({
                        toUid: commanderUid,
                        type: 'SYSTEM_NOTICE',
                        title: 'Team Upgraded',
                        content: `Your team "${team.name}" has been upgraded to OFFICIAL status!`,
                        payload: { teamId }
                    });
                }
            }
        }

    } catch (e) {
        console.error(`[Maintenance] CheckTeamStatus Error for ${teamId}:`, e);
    }
};

/**
 * Check and clean members (BASIC user limit)
 * @param {string} teamId 
 */
const checkMemberStatus = async (teamId) => {
    try {
        const teamRes = await db.collection('teams').doc(teamId).get();
        if (!teamRes.data) return;
        const team = teamRes.data;
        
        if (team.type !== 'OFFICIAL') return;

        const rules = await getRules();
        const now = new Date();
        const limitDate = new Date(now.getTime() - (rules.basic_member_days * 24 * 3600 * 1000));

        const membersRes = await db.collection('team_members').where({
            teamId,
            joinTime: _.lt(limitDate)
        }).get();

        if (membersRes.data.length === 0) return;

        const suspectUids = membersRes.data.map(m => m.uid);
        const basicsRes = await db.collection('users').where({
            uid: _.in(suspectUids),
            account_level: 'BASIC'
        }).get();

        const kickUids = basicsRes.data.map(u => u.uid);

        if (kickUids.length > 0) {
            await db.collection('team_members').where({
                teamId,
                uid: _.in(kickUids)
            }).remove();

            for (const uid of kickUids) {
                await db.collection('team_kick_history').add({
                    data: {
                        teamId,
                        uid,
                        kickTime: db.serverDate(),
                        type: 'AUTO_KICK'
                    }
                });
                
                await messageCtrl.sendMessage({
                    toUid: uid,
                    type: 'SYSTEM_NOTICE',
                    title: 'Team Membership Ended',
                    content: `You have been removed from "${team.name}" after ${rules.basic_member_days} days (Basic Plan limit). Upgrade to TEAM or above to rejoin immediately.`,
                    payload: { teamId }
                });
            }
            console.log(`[Maintenance] Kicked ${kickUids.length} BASIC users from team ${teamId}`);
        }
    } catch (e) {
        console.error(`[Maintenance] CheckMemberStatus Error for ${teamId}:`, e);
    }
};

/**
 * Lazy check for a user
 */
const checkUserTeams = async (uid) => {
    try {
        const memberRes = await db.collection('team_members').where({ uid }).get();
        const teamIds = memberRes.data.map(m => m.teamId);
        const uniqueTeamIds = [...new Set(teamIds)];

        for (const tid of uniqueTeamIds) {
            await checkTeamStatus(tid);
            await checkMemberStatus(tid);
        }
    } catch (e) {
        console.error(`[Maintenance] CheckUserTeams Error for ${uid}:`, e);
    }
};

const dailyMaintenance = async (event) => {
    // 1. 清理临时队伍
    const tempTeams = await db.collection('teams').where({
        type: 'TEMPORARY',
        status: 'NORMAL'
    }).limit(1000).get();

    for (const team of tempTeams.data) {
        await checkTeamStatus(team._id);
    }

    // 2. 清理正式队伍
    const offTeams = await db.collection('teams').where({
        type: 'OFFICIAL'
    }).limit(1000).get();

    for (const team of offTeams.data) {
        await checkMemberStatus(team._id);
    }

    // 3. 清理过期赛事的邀请码 (释放邀请码池)
    try {
        const now = new Date();
        now.setHours(0, 0, 0, 0);
        
        // 查找有邀请码的赛事 (这里不使用复杂的查询条件，以防数据结构不规范)
        const tournaments = await db.collection('team_tournaments').where({
            invitationCode: _.neq('')
        }).limit(1000).get();
        
        let clearedCount = 0;
        for (const t of tournaments.data) {
            if (t.dateRange) {
                const parts = t.dateRange.split(' - ');
                if (parts.length >= 2) {
                    const endStr = parts[1].trim();
                    // 如果结束日期是具体日期且小于当前时间
                    if (endStr !== 'TBD' && /^\d{4}-\d{2}-\d{2}$/.test(endStr)) {
                        const endDate = new Date(endStr.replace(/-/g, '/'));
                        if (endDate < now) {
                            await db.collection('team_tournaments').doc(t._id).update({
                                data: {
                                    invitationCode: '',
                                    updateTime: db.serverDate()
                                }
                            });
                            clearedCount++;
                            console.log(`[Maintenance] Cleared expired invitation code for tournament ${t._id}`);
                        }
                    }
                }
            }
        }
        console.log(`[Maintenance] Cleared ${clearedCount} expired tournament invitation codes.`);
    } catch(e) {
        console.error(`[Maintenance] Clean Expired Tournament Codes Error:`, e);
    }

    return { success: true };
};

module.exports = {
    checkTeamStatus,
    checkMemberStatus,
    checkUserTeams,
    dailyMaintenance
};
