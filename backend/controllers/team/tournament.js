/**
 * File Name: tournament.js
 * File Path: cloudfunctions/endzoneFunctions/controllers/team/tournament.js
 * Version: v 2.3.0
 * Version Notes:
 * 1. [Refactor] Data Structure Migration: 'team_games' now uses hostTeamId/guestTeamId.
 * 2. [Refactor] 'createGame' now denormalizes team names (hostTeamName, guestTeamName) for stable display.
 * 3. [Fix] 'updateGameInfo' no longer allows changing opponent names.
 * 4. [Refactor] Use unified generateCode from helpers.js.
 */

const { cloud, db, _, $ } = require('../../utils/db');
const { getUid, checkTeamRole, safeError, escapeRegex, isAccountActive, generateCode } = require('../../utils/helpers');
const { convertCloudUrls } = require('../../utils/url-helper');
const { syncFileToR2 } = require('../../utils/sync-helper');
const ERR = require('../../utils/error-codes');
const clipAnalysis = require('../clip-analysis');

const getStatusWeight = (status) => {
    const map = { 'LIVE': 1, 'PREP': 2, 'SCHEDULED': 3, 'FINAL': 4 };
    return map[status] || 3;
};

// --- 接口实现 ---

const getPublicTournaments = async (event) => {
    const { page = 1, pageSize = 20 } = event;
    try {
        const skip = (page - 1) * pageSize;
        const list = await db.collection('team_tournaments').aggregate()
            .match({ isPublic: true }) 
            .sort({ createTime: -1 })
            .skip(skip)
            .limit(pageSize)
            .lookup({ from: 'teams', localField: 'teamId', foreignField: '_id', as: 'hostTeam' })
            .lookup({ from: 'teams', localField: 'participatingTeams', foreignField: '_id', as: 'participantsInfo' })
            .lookup({
                from: 'team_games',
                let: { tId: '$_id' },
                pipeline: $.pipeline()
                    .match(_.expr($.and([
                        $.eq(['$tournamentId', '$$tId']),
                        $.eq(['$gameStatus', 'LIVE'])
                    ])))
                    .limit(1)
                    .project({ _id: 1 })
                    .done(),
                as: 'liveGames'
            })
            .project({
                title: 1, season: 1, location: 1, locationLat: 1, locationLng: 1, dateRange: 1, teamId: 1, createTime: 1,
                invitationCode: 1, // [New]
                hostTeamName: $.arrayElemAt(['$hostTeam.name', 0]),
                hostTeamLogo: $.arrayElemAt(['$hostTeam.logoUrl', 0]),
                participantsInfo: { _id: 1, name: 1, logoUrl: 1, level: 1 },
                hasLive: $.gt([$.size('$liveGames'), 0])
            })
            .end();

        const tournaments = await convertCloudUrls(cloud, list.list, 'hostTeamLogo');

        // [Lazy Sync] Background migrate host team logos to R2
        list.list.forEach(t => {
            const logo = t.hostTeamLogo;
            if (logo && typeof logo === 'string' && !logo.startsWith('http')) {
                syncFileToR2(logo, undefined, { autoCleanup: true }).catch(() => {});
            }
        });

        return { success: true, data: tournaments };
    } catch (e) { return { success: false, errMsg: e.message }; }
};

const getTournaments = async (event) => {
    const { teamId, tournamentId } = event;
    if (!teamId && !tournamentId) return { success: false, errCode: ERR.MISSING_PARAMS };
    
    try {
        const matchCondition = {};
        if (teamId) matchCondition.participatingTeams = teamId;
        if (tournamentId) matchCondition._id = tournamentId;

        const list = await db.collection('team_tournaments').aggregate()
            .match(matchCondition) 
            .sort({ createTime: -1 })
            .lookup({ from: 'teams', localField: 'teamId', foreignField: '_id', as: 'hostTeam' })
            .lookup({ from: 'teams', localField: 'participatingTeams', foreignField: '_id', as: 'participantsInfo' })
            .lookup({
                from: 'team_games',
                let: { tId: '$_id' },
                pipeline: $.pipeline()
                    .match(_.expr($.and([
                        $.eq(['$tournamentId', '$$tId']),
                        $.eq(['$gameStatus', 'LIVE'])
                    ])))
                    .limit(1) 
                    .project({ _id: 1 })
                    .done(),
                as: 'liveGames'
            })
            .addFields({
                hasLive: $.gt([$.size('$liveGames'), 0])
            })
            .project({
                title: 1, season: 1, location: 1, locationLat: 1, locationLng: 1, dateRange: 1, teamId: 1, createTime: 1,
                invitationCode: 1, // [New]
                hostTeamName: $.arrayElemAt(['$hostTeam.name', 0]),
                hostTeamLogo: $.arrayElemAt(['$hostTeam.logoUrl', 0]),
                participantsInfo: { _id: 1, name: 1, logoUrl: 1, level: 1 },
                hasLive: 1
            })
            .end();

        const tournaments = list.list;

        // [Lazy Sync] Background migrate host team logos to R2
        tournaments.forEach(t => {
            const logo = t.hostTeamLogo;
            if (logo && typeof logo === 'string' && !logo.startsWith('http')) {
                syncFileToR2(logo, undefined, { autoCleanup: true }).catch(() => {});
            }
        });

        return { success: true, data: tournaments };
    } catch (e) { return { success: false, errMsg: e.message }; }
};

const createTournament = async (event) => {
    let { teamId, title, season, isPublic, location, dateRange, isInvitational } = event;
    const wxContext = cloud.getWXContext();
    if (!teamId || !title) return { success: false, errCode: ERR.MISSING_PARAMS };
    try {
        const uid = getUid();

        // 检查账户有效期
        const userRes = await db.collection('users').where({ uid }).field({ account_level: true, end_date: true }).get();
        if (!isAccountActive(userRes.data[0])) {
            return { success: false, errCode: ERR.PERMISSION_DENIED, errMsg: 'Account expired or restricted' };
        }

        if (!(await checkTeamRole(teamId, uid))) return { success: false, errCode: ERR.PERMISSION_DENIED };
        
        // Normalize location
        if (location) {
            try {
                const mapRes = await db.collection('cities_map').where({
                    key: location.toLowerCase().trim()
                }).get();
                if (mapRes.data.length > 0) {
                    location = mapRes.data[0].val;
                }
            } catch(e) {}
        }

        // Generate a random 5-character code (lowercase + numbers) for ALL tournaments
        let invitationCode = '';
        let exists = true;
        while(exists) {
            invitationCode = generateCode(5);
            const check = await db.collection('team_tournaments').where({ invitationCode }).count();
            if (check.total === 0) exists = false;
        }

        const res = await db.collection('team_tournaments').add({
            data: {
                teamId, 
                participatingTeams: [teamId],
                title: title.trim(), season: season || '', location: location || '', dateRange: dateRange || '', 
                isPublic: !!isPublic,
                isInvitational: !!isInvitational, // Keep field for legacy compatibility, though UI might hide it
                invitationCode: invitationCode,
                stats: { wins: 0, losses: 0, ties: 0, pointsFor: 0, pointsAgainst: 0 },
                createTime: db.serverDate(), updateTime: db.serverDate(), creatorUid: uid
            }
        });
        return { success: true, id: res._id, invitationCode };
    } catch (e) { return { success: false, errMsg: e.message }; }
};

const updateTournament = async (event) => {
    const { tournamentId, title, season, isPublic, location, locationLat, locationLng, dateRange } = event;
    const wxContext = cloud.getWXContext();
    if (!tournamentId) return { success: false, errCode: ERR.MISSING_PARAMS };
    try {
        const uid = getUid();

        // 检查账户有效期
        const userDocRes = await db.collection('users').where({ uid }).field({ account_level: true, end_date: true }).get();
        if (!isAccountActive(userDocRes.data[0])) {
            return { success: false, errCode: ERR.PERMISSION_DENIED, errMsg: 'Account expired or restricted' };
        }

        const tourRes = await db.collection('team_tournaments').doc(tournamentId).get();
        if (!tourRes.data) return { success: false, errCode: ERR.NOT_FOUND };

        if (!(await checkTeamRole(tourRes.data.teamId, uid))) return { success: false, errCode: ERR.PERMISSION_DENIED };

        const updateData = { updateTime: db.serverDate() };
        if (title !== undefined) updateData.title = title.trim();
        if (season !== undefined) updateData.season = season;
        if (isPublic !== undefined) updateData.isPublic = isPublic;
        if (location !== undefined) updateData.location = location;
        if (locationLat !== undefined) updateData.locationLat = locationLat;
        if (locationLng !== undefined) updateData.locationLng = locationLng;
        if (dateRange !== undefined) updateData.dateRange = dateRange;
        await db.collection('team_tournaments').doc(tournamentId).update({ data: updateData });
        return { success: true };
    } catch (e) { return { success: false, errMsg: e.message }; }
};


const deleteTournament = async (event) => {
    const { tournamentId } = event;
    const wxContext = cloud.getWXContext();
    try {
        const uid = getUid();
        const tourRes = await db.collection('team_tournaments').doc(tournamentId).get();
        if (!tourRes.data) return { success: false, errMsg: 'Not found' };
        
        if (!(await checkTeamRole(tourRes.data.teamId, uid))) return { success: false, errMsg: 'Permission Denied' };
        
        await db.collection('team_games').where({ tournamentId }).remove();
        await clipAnalysis.deleteByTournament({ tournamentId });
        await db.collection('team_tournaments').doc(tournamentId).remove();
        return { success: true };
    } catch (e) { return { success: false, errMsg: e.message }; }
};

const createGame = async (event) => {
    const { tournamentId, opponentName, opponentId, startTime, location, duration, requestingTeamId } = event;
    const wxContext = cloud.getWXContext();
    if (!tournamentId || !opponentName || !startTime || !requestingTeamId) return { success: false, errCode: ERR.MISSING_PARAMS };
    try {
        const uid = getUid();
        const tourRes = await db.collection('team_tournaments').doc(tournamentId).get();
        const tournament = tourRes.data;
        
        if (!tournament.participatingTeams || !tournament.participatingTeams.includes(requestingTeamId)) {
            return { success: false, errCode: ERR.NOT_PARTICIPANT };
        }

        if (!(await checkTeamRole(requestingTeamId, uid))) return { success: false, errCode: ERR.PERMISSION_DENIED };
        
        // [New] Fetch host team name
        const hostTeamRes = await db.collection('teams').doc(requestingTeamId).get();
        const hostTeamName = hostTeamRes.data.name;

        const gameStatus = 'SCHEDULED';
        const weight = getStatusWeight(gameStatus);
        
        // [New] Data Structure
        const res = await db.collection('team_games').add({
            data: {
                tournamentId, 
                hostTeamId: requestingTeamId, 
                hostTeamName: hostTeamName,
                guestTeamId: opponentId || null, 
                guestTeamName: opponentName.trim(),
                
                // Legacy fields for backward compatibility
                teamId: requestingTeamId,
                opponentId: opponentId || '',
                opponentName: opponentName.trim(),
                
                gameStatus, statusWeight: weight,
                score: { home: 0, guest: 0 },
                timeAnchors: { prepTime: null, startTime: new Date(startTime), endTime: null },
                location: location || '',
                duration: duration || 24,
                liveStats: { possession: 'HOME', down: 1, toGo: 10, yardLine: 20 },
                createTime: db.serverDate(), updateTime: db.serverDate()
            }
        });
        return { success: true, id: res._id };
    } catch (e) { return { success: false, errMsg: e.message }; }
};

const getGames = async (event) => {
    const { tournamentId, relatedTeamId } = event;
    if (!tournamentId) return { success: false, errMsg: 'Missing tournamentId' };
    try {
        // Build match condition
        let matchCondition = { tournamentId };
        
        if (relatedTeamId) {
            matchCondition = _.and([
                { tournamentId: tournamentId },
                _.or([
                    { hostTeamId: relatedTeamId },
                    { guestTeamId: relatedTeamId },
                    { teamId: relatedTeamId },      // Legacy
                    { opponentId: relatedTeamId }   // Legacy
                ])
            ]);
        }

        // Use aggregate to join team logos
        const pipeline = db.collection('team_games').aggregate()
            .match(matchCondition)
            .lookup({
                from: 'teams',
                localField: 'hostTeamId',
                foreignField: '_id',
                as: 'hostTeamInfo'
            })
            .lookup({
                from: 'teams',
                localField: 'guestTeamId',
                foreignField: '_id',
                as: 'guestTeamInfo'
            })
            .addFields({
                hostLogo: $.arrayElemAt(['$hostTeamInfo.logoUrl', 0]),
                guestLogo: $.arrayElemAt(['$guestTeamInfo.logoUrl', 0]),
                hostLevel: $.arrayElemAt(['$hostTeamInfo.level', 0]),
                guestLevel: $.arrayElemAt(['$guestTeamInfo.level', 0]),
                statusWeight: {
                    $switch: {
                        branches: [
                            { case: { $eq: ['$gameStatus', 'LIVE'] }, then: 1 },
                            { case: { $eq: ['$gameStatus', 'PREP'] }, then: 2 },
                            { case: { $eq: ['$gameStatus', 'SCHEDULED'] }, then: 3 },
                            { case: { $eq: ['$gameStatus', 'FINAL'] }, then: 4 }
                        ],
                        default: 3
                    }
                }
            })
            .sort({ statusWeight: 1 })
            .addFields({
                // Secondary sort by time
                startTime: '$timeAnchors.startTime'
            })
            .sort({
                statusWeight: 1,
                startTime: 1
            })
            .project({
                // Include all game fields
                tournamentId: 1,
                hostTeamId: 1,
                hostTeamName: 1,
                guestTeamId: 1,
                guestTeamName: 1,
                hostLogo: 1,
                guestLogo: 1,
                hostLevel: 1,
                guestLevel: 1,
                // Legacy fields
                teamId: 1,
                opponentId: 1,
                opponentName: 1,
                // Game info
                gameStatus: 1,
                statusWeight: 1,
                score: 1,
                timeAnchors: 1,
                location: 1,
                duration: 1,
                liveStats: 1,
                createTime: 1,
                updateTime: 1,
                guestConfirmed: 1,
                _id: 1
            });

        const res = await pipeline.end();
        let rawGames = res.list || [];
        
        // [New] Convert Cloud URLs to HTTP for logos
        let games = await convertCloudUrls(cloud, rawGames, 'hostLogo');
        games = await convertCloudUrls(cloud, games, 'guestLogo');

        // [Debug] Log logo status
        if (games.length > 0) {
            console.log('[getGames] First game logo debug:', {
                id: games[0]._id,
                hostLogo: games[0].hostLogo,
                guestLogo: games[0].guestLogo
            });
        }
        
        // [Double Check] In-memory filter (for safety)
        if (relatedTeamId) {
            games = games.filter(g => 
                g.hostTeamId === relatedTeamId || g.guestTeamId === relatedTeamId ||
                g.teamId === relatedTeamId || g.opponentId === relatedTeamId
            );
        }

        // Final sort for FINAL games (most recent first)
        games.sort((a, b) => {
            if (a.gameStatus === 'FINAL' && b.gameStatus === 'FINAL') {
                const timeA = a.timeAnchors?.startTime ? new Date(a.timeAnchors.startTime).getTime() : 0;
                const timeB = b.timeAnchors?.startTime ? new Date(b.timeAnchors.startTime).getTime() : 0;
                return timeB - timeA; // Most recent first
            }
            return 0; // Keep existing order from aggregation
        });
        
        // [Lazy Sync] Background migrate team logos to R2
        games.forEach(g => {
            if (g.hostLogo && typeof g.hostLogo === 'string' && !g.hostLogo.startsWith('http')) {
                syncFileToR2(g.hostLogo, undefined, { autoCleanup: true }).catch(() => {});
            }
            if (g.guestLogo && typeof g.guestLogo === 'string' && !g.guestLogo.startsWith('http')) {
                syncFileToR2(g.guestLogo, undefined, { autoCleanup: true }).catch(() => {});
            }
        });
        
        return { success: true, data: games };
    } catch (e) { 
        console.error('getGames error:', e);
        return { success: false, errMsg: e.message }; 
    }
};

const updateGameStatus = async (event) => {
    const { gameId, status } = event;
    const wxContext = cloud.getWXContext();
    if (!['SCHEDULED', 'PREP', 'LIVE', 'FINAL'].includes(status)) return { success: false, errCode: ERR.INVALID_STATUS };
    try {
        const uid = getUid();
        const gameRes = await db.collection('team_games').doc(gameId).get();
        if (!gameRes.data) return { success: false, errCode: ERR.NOT_FOUND };
        
        // Check host
        const hostId = gameRes.data.hostTeamId || gameRes.data.teamId;
        if (!(await checkTeamRole(hostId, uid))) return { success: false, errCode: ERR.PERMISSION_DENIED };
        
        const weight = getStatusWeight(status);
        const updateData = { gameStatus: status, statusWeight: weight, updateTime: db.serverDate() };
        if (status === 'PREP' && !gameRes.data.timeAnchors.prepTime) updateData['timeAnchors.prepTime'] = db.serverDate();
        if (status === 'FINAL') updateData['timeAnchors.endTime'] = db.serverDate();
        await db.collection('team_games').doc(gameId).update({ data: updateData });
        return { success: true };
    } catch (e) { return { success: false, errMsg: e.message }; }
};

const updateGameScore = async (event) => {
    const { gameId, home, guest } = event;
    const wxContext = cloud.getWXContext();
    try {
        const uid = getUid();
        const gameRes = await db.collection('team_games').doc(gameId).get();
        
        const hostId = gameRes.data.hostTeamId || gameRes.data.teamId;
        if (!(await checkTeamRole(hostId, uid))) return { success: false, errMsg: 'Permission Denied' };
        
        const updateData = { updateTime: db.serverDate() };
        if (home !== undefined) updateData['score.home'] = home;
        if (guest !== undefined) updateData['score.guest'] = guest;
        await db.collection('team_games').doc(gameId).update({ data: updateData });
        return { success: true };
    } catch (e) { return { success: false, errMsg: e.message }; }
};

const updateGameInfo = async (event) => {
    const { gameId, startTime, location, duration, guestTeamId, guestTeamName } = event;
    const wxContext = cloud.getWXContext();
    if (!gameId) return { success: false, errCode: ERR.MISSING_PARAMS };
    try {
        const uid = getUid();
        const gameRes = await db.collection('team_games').doc(gameId).get();
        if (!gameRes.data) return { success: false, errCode: ERR.NOT_FOUND };
        
        const hostId = gameRes.data.hostTeamId || gameRes.data.teamId;
        if (!(await checkTeamRole(hostId, uid))) return { success: false, errCode: ERR.PERMISSION_DENIED };
        
        const updateData = { updateTime: db.serverDate() };
        
        // [New] Allow linking guest team if it was empty
        const currentGuestId = gameRes.data.guestTeamId || gameRes.data.opponentId;
        if (!currentGuestId) {
            if (guestTeamId) {
                updateData.guestTeamId = guestTeamId;
                updateData.opponentId = guestTeamId; // Legacy
            }
            if (guestTeamName) {
                updateData.guestTeamName = guestTeamName.trim();
                updateData.opponentName = guestTeamName.trim(); // Legacy
            }
        }

        if (location !== undefined) updateData.location = location;
        if (startTime) updateData['timeAnchors.startTime'] = new Date(startTime);
        if (duration) updateData.duration = duration;
        await db.collection('team_games').doc(gameId).update({ data: updateData });
        return { success: true };
    } catch (e) { return { success: false, errMsg: e.message }; }
};

const updateGamePossession = async (event) => {
    const { gameId, possession } = event;
    const wxContext = cloud.getWXContext();
    if (!gameId || !['HOME', 'GUEST'].includes(possession)) return { success: false, errMsg: 'Invalid params' };
    try {
        const uid = getUid();
        const gameRes = await db.collection('team_games').doc(gameId).get();
        if (!gameRes.data) return { success: false, errMsg: 'Game not found' };
        
        const hostId = gameRes.data.hostTeamId || gameRes.data.teamId;
        if (!(await checkTeamRole(hostId, uid))) return { success: false, errMsg: 'Permission Denied' };
        
        await db.collection('team_games').doc(gameId).update({
            data: { 'liveStats.possession': possession, updateTime: db.serverDate() }
        });
        return { success: true };
    } catch (e) { return { success: false, errMsg: e.message }; }
};

const deleteGame = async (event) => {
    const { gameId } = event;
    const wxContext = cloud.getWXContext();
    try {
        const uid = getUid();
        const gameRes = await db.collection('team_games').doc(gameId).get();
        if (!gameRes.data) return { success: false, errMsg: 'Not found' };
        
        const hostId = gameRes.data.hostTeamId || gameRes.data.teamId;
        if (!(await checkTeamRole(hostId, uid))) return { success: false, errMsg: 'Permission Denied' };
        
        await db.collection('team_games').doc(gameId).remove();
        return { success: true };
    } catch (e) { return { success: false, errMsg: e.message }; }
};

const searchTournaments = async (event) => {
    let { city, query } = event; // Support 'query' for mixed input
    const searchTerm = (query || city || '').trim();
    
    if (!searchTerm) return { success: false, errMsg: 'Input is required' };
    
    // 1. Try Invitation Code (4 alphanumeric)
    // We allow case-insensitive match for the user's convenience, 
    // but the code is generated lowercase.
    const isCodeFormat = /^[a-z0-9]{4}$/i.test(searchTerm);
    
    if (isCodeFormat) {
        try {
            const codeRes = await db.collection('team_tournaments').where({ 
                invitationCode: searchTerm.toLowerCase() 
            }).get();
            
            if (codeRes.data.length > 0) {
                const tour = codeRes.data[0];
                return { success: true, data: [tour], matchType: 'CODE' };
            }
        } catch(e) { console.warn('Code search failed', e); }
    }

    // 2. Try City Search (Existing Logic)
    let searchLocation = searchTerm;
    try {
        const mapRes = await db.collection('cities_map').where({
            key: searchTerm.toLowerCase()
        }).get();
        if (mapRes.data.length > 0) {
            searchLocation = mapRes.data[0].val;
        }
    } catch(e) { console.warn('City map lookup failed', e); }

    try {
        const list = await db.collection('team_tournaments')
            .where({
                location: db.RegExp({ regexp: escapeRegex(searchLocation), options: 'i' })
            })
            .orderBy('createTime', 'desc')
            .limit(50) 
            .get();
            
        const now = new Date();
        now.setHours(0, 0, 0, 0);
        
        const activeList = list.data.filter(t => {
            if (!t.dateRange) return true;
            const parts = t.dateRange.split(' - ');
            if (parts.length < 2) return true;
            const endStr = parts[1].trim();
            if (endStr === 'TBD' || endStr === '待定') return true;
            
            try {
                const endDate = new Date(endStr.replace(/-/g, '/'));
                return endDate >= now;
            } catch (e) { return true; }
        });
        
        return { 
            success: true, 
            data: activeList, 
            normalizedCity: searchLocation, 
            matchType: 'CITY',
            // [New] Hint if it looked like a code but nothing was found
            possibleCodeMismatch: isCodeFormat && activeList.length === 0 
        };
    } catch (e) { return safeError('searchTournaments', e); }
};

const joinTournament = async (event) => {
    const { tournamentId, teamId, invitationCode } = event;
    const wxContext = cloud.getWXContext();
    if ((!tournamentId && !invitationCode) || !teamId) return { success: false, errMsg: 'Missing params' };
    
    try {
        // 1. 前置并行查询：加快响应速度
        const [uid, teamRes] = await Promise.all([
            getUid(),
            db.collection('teams').doc(teamId).get()
        ]);
        
        if (!teamRes.data) return { success: false, errMsg: 'Team not found' };
        if (!(await checkTeamRole(teamId, uid))) return { success: false, errMsg: 'Permission Denied' };
        
        let targetTournamentId = tournamentId;

        // 2. 解析邀请码
        if (invitationCode) {
            const tourRes = await db.collection('team_tournaments').where({ invitationCode }).limit(1).get();
            if (tourRes.data.length === 0) {
                return { success: false, errMsg: 'Invalid invitation code' };
            }
            targetTournamentId = tourRes.data[0]._id;
        }

        if (!targetTournamentId) return { success: false, errMsg: 'Tournament not found' };

        // 3. 执行加入动作 (写入)
        // 注：不同级别的球队允许加入同一赛事，级别仅用于比赛对手匹配时的过滤
        await db.collection('team_tournaments').doc(targetTournamentId).update({
            data: {
                participatingTeams: _.addToSet(teamId)
            }
        });

        // 5. 使用批量更新(updateMany)替代低效的循环更新，大幅提升性能并减少报错概率
        const teamName = teamRes.data.name;
        
        await db.collection('team_games').where({
            tournamentId: targetTournamentId,
            opponentName: teamName,
            opponentId: _.in([null, ''])
        }).update({
            data: {
                guestTeamId: teamId,
                guestTeamName: teamName,
                opponentId: teamId, 
                updateTime: db.serverDate()
            }
        });

        return { success: true };
    } catch(e) { return safeError('joinTournament', e); }
};

const swapGameSides = async (event) => {
    const { gameId } = event;
    const wxContext = cloud.getWXContext();
    try {
        const uid = getUid();
        const gameRes = await db.collection('team_games').doc(gameId).get();
        const game = gameRes.data;
        
        // [New] Check game status
        if (['LIVE', 'FINAL'].includes(game.gameStatus)) {
            return { success: false, errCode: ERR.GAME_LOCKED };
        }

        const hostId = game.hostTeamId || game.teamId;
        if (!(await checkTeamRole(hostId, uid))) return { success: false, errCode: ERR.PERMISSION_DENIED };
        if (!game.guestTeamId && !game.opponentId) return { success: false, errCode: ERR.NO_OPPONENT };

        const updateData = {
            // New structure swap
            hostTeamId: game.guestTeamId || game.opponentId,
            guestTeamId: game.hostTeamId || game.teamId,
            hostTeamName: game.guestTeamName || game.opponentName,
            guestTeamName: game.hostTeamName,
            
            // Legacy swap
            teamId: game.opponentId,
            opponentId: game.teamId,
            opponentName: game.hostTeamName,
            
            'score.home': game.score.guest,
            'score.guest': game.score.home,
            'liveStats.possession': game.liveStats.possession === 'HOME' ? 'GUEST' : 'HOME',
            updateTime: db.serverDate()
        };
        
        await db.collection('team_games').doc(gameId).update({ data: updateData });
        return { success: true };
    } catch(e) { return safeError('swapGameSides', e); }
};

const confirmGame = async (event) => {
    const { gameId } = event;
    const wxContext = cloud.getWXContext();
    try {
        const uid = getUid();
        const gameRes = await db.collection('team_games').doc(gameId).get();
        
        const guestId = gameRes.data.guestTeamId || gameRes.data.opponentId;
        if (!(await checkTeamRole(guestId, uid))) return { success: false, errCode: ERR.NOT_GUEST_TEAM };
        
        await db.collection('team_games').doc(gameId).update({
            data: { guestConfirmed: true }
        });
        return { success: true };
    } catch(e) { return safeError('confirmGame', e); }
};

const getGamePlayerStats = async (event) => {
    const { gameId, teamId } = event; // [New] Expect teamId from the client
    const wxContext = cloud.getWXContext();
    try {
        const uid = getUid();

        // [New] If no team context is provided (e.g., public view), or user is not logged in, return empty.
        if (!teamId || !uid) {
            return { success: true, players: [] };
        }

        const gameRes = await db.collection('team_games').doc(gameId).get();
        const game = gameRes.data;
        const hostId = game.hostTeamId || game.teamId;
        const guestId = game.guestTeamId || game.opponentId;

        // Security check: Ensure the requested teamId is part of this game
        if (teamId !== hostId && teamId !== guestId) {
            return { success: false, errMsg: 'Requested team is not part of this game.' };
        }
        
        // Security check: Ensure the user is a member of the team they are requesting
        const memberCheck = await db.collection('team_members').where({ uid: uid, teamId: teamId }).count();
        if (memberCheck.total === 0) {
            return { success: false, errMsg: 'User is not a member of the requested team.'};
        }
        
        const myTeamId = teamId; // Use the explicitly passed teamId

        // Fetch all members of "my team"
        const allMembersRes = await db.collection('team_members').where({ teamId: myTeamId }).limit(100).get();
        const memberUids = allMembersRes.data.map(m => m.uid);

        if (memberUids.length === 0) return { success: true, players: [] };

        // Fetch user profiles and check-in stats in parallel
        let usersRes, statsRes;
        try {
            const results = await Promise.all([
                db.collection('users').where({ uid: _.in(memberUids) }).field({ uid: true, profile: true }).get(),
                db.collection('team_game_player_stats').where({ gameId: gameId, teamId: myTeamId }).get().catch(err => {
                    if (err.errMsg.includes('DATABASE_COLLECTION_NOT_EXIST')) return { data: [] };
                    throw err;
                })
            ]);
            usersRes = results[0];
            statsRes = results[1];
        } catch (e) {
            console.error('[Tournament] Fetch roster details failed:', e);
            return { success: false, errMsg: e.message };
        }

        const usersMap = {};
        usersRes.data.forEach(u => usersMap[u.uid] = u);
        const playedMap = {};
        statsRes.data.forEach(s => playedMap[s.uid] = true);

        const players = allMembersRes.data.map(m => {
            const u = usersMap[m.uid] || {};
            return {
                uid: m.uid,
                nickName: u.profile?.nickName || 'Unknown User',
                avatarUrl: u.profile?.avatarUrl || '',
                hasPlayed: !!playedMap[m.uid]
            };
        });

        const playerList = await convertCloudUrls(cloud, players, 'avatarUrl');

        // [Lazy Sync] Background migrate player avatars to R2
        playerList.forEach(p => {
            if (p.avatarUrl && typeof p.avatarUrl === 'string' && !p.avatarUrl.startsWith('http')) {
                syncFileToR2(p.avatarUrl, undefined, { autoCleanup: true }).catch(() => {});
            }
        });

        return { success: true, players: playerList };
    } catch(e) { return safeError('getGamePlayerStats', e); }
};

const updateGamePlayerStatus = async (event) => {
    const { gameId, targetUid, hasPlayed } = event;
    const wxContext = cloud.getWXContext();
    try {
        const uid = getUid();
        const gameRes = await db.collection('team_games').doc(gameId).get();
        const game = gameRes.data;
        const hostId = game.hostTeamId || game.teamId;
        const guestId = game.guestTeamId || game.opponentId;

        // Check permission: must manage one of the teams
        const isHostManager = await checkTeamRole(hostId, uid);
        const isGuestManager = guestId ? await checkTeamRole(guestId, uid) : false;

        if (!isHostManager && !isGuestManager) return { success: false, errMsg: 'Permission Denied' };

        if (hasPlayed) {
            // Find which team the player belongs to
            const memRes = await db.collection('team_members').where({ uid: targetUid, teamId: _.in([hostId, guestId]) }).get();
            if (memRes.data.length === 0) return { success: false, errMsg: 'Player not in teams' };
            const teamId = memRes.data[0].teamId;

            const exist = await db.collection('team_game_player_stats').where({ gameId, uid: targetUid }).count();
            if (exist.total === 0) {
                await db.collection('team_game_player_stats').add({
                    data: {
                        gameId, teamId, uid: targetUid, hasPlayed: true, updateTime: db.serverDate()
                    }
                });
            }
        } else {
            await db.collection('team_game_player_stats').where({ gameId, uid: targetUid }).remove();
        }
        return { success: true };
    } catch(e) { return safeError('updateGamePlayerStatus', e); }
};

/**
 * leaveTournament - 退出赛事（仅适用于非主办球队，且无任何比赛记录）
 *
 * 规则：
 * 1. 主办球队（tournament.teamId）不可退出，只能删除赛事
 * 2. 若该球队在本赛事中有任何比赛记录（主场或客场），则拒绝退出
 * 3. 权限：COMMANDER 或 COACH
 */
const leaveTournament = async (event) => {
    const { tournamentId, teamId } = event;
    const wxContext = cloud.getWXContext();
    if (!tournamentId || !teamId) return { success: false, errCode: ERR.MISSING_PARAMS };

    try {
        const uid = getUid();

        // 1. 权限校验
        if (!(await checkTeamRole(teamId, uid))) {
            return { success: false, errCode: ERR.PERMISSION_DENIED };
        }

        // 2. 获取赛事信息
        const tourRes = await db.collection('team_tournaments').doc(tournamentId).get();
        if (!tourRes.data) return { success: false, errCode: ERR.NOT_FOUND };

        // 3. 主办球队不可退出
        if (tourRes.data.teamId === teamId) {
            return { success: false, errCode: ERR.PERMISSION_DENIED, errMsg: 'Host team cannot leave. Use deleteTournament instead.' };
        }

        // 4. 检查是否有比赛记录（主场或客场均计入）
        const [hostGames, guestGames] = await Promise.all([
            db.collection('team_games').where({
                tournamentId,
                hostTeamId: teamId
            }).count(),
            db.collection('team_games').where({
                tournamentId,
                guestTeamId: teamId
            }).count()
        ]);

        const totalGames = (hostGames.total || 0) + (guestGames.total || 0);
        if (totalGames > 0) {
            return { success: false, errCode: ERR.HAS_GAME_RECORDS };
        }

        // 5. 从参赛队列表中移除
        await db.collection('team_tournaments').doc(tournamentId).update({
            data: {
                participatingTeams: _.pull(teamId),
                updateTime: db.serverDate()
            }
        });

        return { success: true };
    } catch(e) { return safeError('leaveTournament', e); }
};

module.exports = {
    createTournament, getTournaments, getPublicTournaments, updateTournament, deleteTournament,
    createGame, getGames, updateGameStatus, updateGameScore, deleteGame,
    updateGameInfo, updateGamePossession, searchTournaments, joinTournament, leaveTournament,
    swapGameSides, confirmGame, getGamePlayerStats, updateGamePlayerStatus
};