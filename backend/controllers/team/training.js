/**
 * File Name: training.js
 * File Path: cloudfunctions/endzoneFunctions/controllers/team/training.js
 * Version: v 1.8.0
 */
const { cloud, db, _, $ } = require('../../utils/db');
const { getUid, checkTeamRole, isAccountActive, safeError } = require('../../utils/helpers');

const { convertCloudUrls } = require('../../utils/url-helper');

const createTeamTraining = async (event) => {
  const { teamId, title, startTime, location, locationLat, locationLng, description, linkedTacticIds } = event;
  const wxContext = cloud.getWXContext();
  try {
    const uid = getUid();
    
    // 检查账户有效期并获取基本资料
    const userRes = await db.collection('users').where({ uid }).field({ 
        account_level: true, 
        end_date: true,
        'profile.nickName': true 
    }).get();
    const userDoc = userRes.data[0];

    if (!isAccountActive(userDoc)) {
        return { success: false, errCode: 'PERMISSION_DENIED', errMsg: 'Account expired or restricted' };
    }

    if (!(await checkTeamRole(teamId, uid))) return { success: false, errMsg: 'Denied' };
    
    const trainingData = {
        teamId,
        title,
        description: description || '',
        startTime: new Date(startTime),
        location: location || '',
        locationLat: locationLat ?? null,
        locationLng: locationLng ?? null,
        linkedTacticIds: linkedTacticIds || [],
        status: 'UPCOMING',
        creatorUid: uid,
        creatorName: userDoc?.profile?.nickName || 'Coach',
        createTime: db.serverDate(),
        updateTime: db.serverDate()
    };

    const res = await db.collection('team_trainings').add({ data: trainingData });
    await db.collection('team_training_attendance').add({ data: { trainingId: res._id, uid, status: 'GOING', updateTime: db.serverDate() } });
    return { success: true, trainingId: res._id };
  } catch (e) { return safeError('createTeamTraining', e); }
};

const getTeamTrainings = async (event) => {
  const { teamId, filterType = 'ALL', page = 1, pageSize = 20 } = event;
  try {
    let query = { teamId };
    
    // Date-based filtering
    const now = new Date();
    if (filterType === 'UPCOMING') {
        query.startTime = _.gte(now);
    } else if (filterType === 'HISTORY') {
        query.startTime = _.lt(now);
    }

    const res = await db.collection('team_trainings')
        .where(query)
        .orderBy('startTime', 'desc')
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .get();

    const trainings = res.data;
    if (trainings.length === 0) return { success: true, data: [] };

    const tIds = trainings.map(t => t._id);
    const attRes = await db.collection('team_training_attendance').where({ trainingId: _.in(tIds) }).get();
    const attMap = {};
    attRes.data.forEach(r => {
      if (!attMap[r.trainingId]) attMap[r.trainingId] = { going: 0, declined: 0 };
      if (r.status === 'GOING') attMap[r.trainingId].going++;
      else if (r.status === 'DECLINED') attMap[r.trainingId].declined++;
    });
    return { success: true, data: trainings.map(t => ({ ...t, attendanceStats: attMap[t._id] || { going: 0, declined: 0 } })) };
  } catch (e) { return safeError('getTeamTrainings', e); }
};

const updateTrainingAttendance = async (event) => {
  const { trainingId, status } = event;
  const wxContext = cloud.getWXContext();
  try {
    const uid = getUid();
    const check = await db.collection('team_training_attendance').where({ trainingId, uid }).get();
    if (check.data.length > 0) await db.collection('team_training_attendance').doc(check.data[0]._id).update({ data: { status, updateTime: db.serverDate() } });
    else await db.collection('team_training_attendance').add({ data: { trainingId, uid, status, updateTime: db.serverDate() } });
    return { success: true };
  } catch (e) { return safeError('updateTrainingAttendance', e); }
};

const getTrainingDetail = async (event) => {
  const { trainingId } = event;
  const wxContext = cloud.getWXContext();
  try {
    const uid = getUid();
    const tRes = await db.collection('team_trainings').doc(trainingId).get();
    const training = tRes.data;
    let tacticInfos = [];
    if (training.linkedTacticIds?.length > 0) {
      const tacRes = await db.collection('tactics').where({ _id: _.in(training.linkedTacticIds) }).field({ title: true, thumbnailUrl: true, type: true }).get();
      tacticInfos = await convertCloudUrls(cloud, tacRes.data, 'thumbnailUrl');
    }
    const allAtt = await db.collection('team_training_attendance').where({ trainingId }).get();
    const myRec = allAtt.data.find(r => r.uid === uid);
    const goingUids = allAtt.data.filter(r => r.status === 'GOING').map(r => r.uid);
    
    // [New] Fetch Check-ins
    const checkInRes = await db.collection('team_training_checkins').where({ trainingId }).get();
    const checkInMap = {};
    checkInRes.data.forEach(c => { checkInMap[c.uid] = true; });

    let attendees = [];
    if (goingUids.length > 0) {
      const usersRes = await db.collection('users').where({ uid: _.in(goingUids) }).field({ uid: true, 'profile': 1 }).get();
      attendees = await convertCloudUrls(cloud, usersRes.data, 'profile.avatarUrl');
      // Merge check-in status
      attendees = attendees.map(a => ({ ...a, isCheckedIn: !!checkInMap[a.uid] }));
    }
    return { success: true, data: { ...training, tacticInfos, myStatus: myRec ? myRec.status : 'PENDING', attendees } };
  } catch (e) { return safeError('getTrainingDetail', e); }
};

const updateTeamTraining = async (event) => {
  const { trainingId, title, startTime, location, locationLat, locationLng, description, linkedTacticIds } = event;
  const wxContext = cloud.getWXContext();
  try {
    const uid = getUid();
    const t = await db.collection('team_trainings').doc(trainingId).get();
    if (!(await checkTeamRole(t.data.teamId, uid))) return { success: false, errMsg: 'Denied' };
    await db.collection('team_trainings').doc(trainingId).update({
      data: {
        title,
        description: description || '',
        startTime: new Date(startTime),
        location: location || '',
        locationLat: locationLat ?? null,
        locationLng: locationLng ?? null,
        linkedTacticIds: linkedTacticIds || [],
        updateTime: db.serverDate()
      }
    });
    return { success: true };
  } catch (e) { return safeError('updateTeamTraining', e); }
};

const deleteTeamTraining = async (event) => {
  const { trainingId } = event;
  const wxContext = cloud.getWXContext();
  try {
    const uid = getUid();
    const t = await db.collection('team_trainings').doc(trainingId).get();
    if (!(await checkTeamRole(t.data.teamId, uid))) return { success: false, errMsg: 'Denied' };
    await db.collection('team_training_attendance').where({ trainingId }).remove();
    await db.collection('team_training_checkins').where({ trainingId }).remove(); // Cleanup checkins
    await db.collection('team_trainings').doc(trainingId).remove();
    return { success: true };
  } catch (e) { return safeError('deleteTeamTraining', e); }
};

const markAttendance = async (event) => {
    const { trainingId, targetUid, status } = event;
    const wxContext = cloud.getWXContext();
    try {
        const uid = getUid();
        const t = await db.collection('team_trainings').doc(trainingId).get();
        if (!t.data) return { success: false, errMsg: 'Not Found' };
        
        // Only Coach/Commander can mark attendance
        if (!(await checkTeamRole(t.data.teamId, uid))) return { success: false, errMsg: 'Denied' };

        if (status) {
            // Mark Present
            const exist = await db.collection('team_training_checkins').where({ trainingId, uid: targetUid }).count();
            if (exist.total === 0) {
                await db.collection('team_training_checkins').add({
                    data: {
                        trainingId,
                        uid: targetUid,
                        status: 'PRESENT',
                        operatorUid: uid,
                        checkInTime: db.serverDate()
                    }
                });
            }
        } else {
            // Mark Absent (Remove record)
            await db.collection('team_training_checkins').where({ trainingId, uid: targetUid }).remove();
        }
        return { success: true };
    } catch(e) { return safeError('markAttendance', e); }
};

module.exports = { createTeamTraining, getTeamTrainings, updateTrainingAttendance, getTrainingDetail, updateTeamTraining, deleteTeamTraining, markAttendance };