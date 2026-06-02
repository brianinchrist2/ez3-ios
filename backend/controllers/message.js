/**
 * File Name: message.js
 * File Path: cloudfunctions/endzoneFunctions/controllers/message.js
 * Version: v 1.1.0
 * Version Notes:
 * 1. [Security] Replaced raw error messages with safeError helper
 */
const { cloud, db, _, $ } = require('../utils/db');
const { getUid, safeError } = require('../utils/helpers');

const sendMessage = async (event) => {
  const { toUid, type, msgType, payload, title, content } = event;
  const finalType = msgType || type;
  const wxContext = cloud.getWXContext();  try {
    const uid = getUid();
    const userRes = await db.collection('users').where({ uid }).get();
    const senderProfile = userRes.data[0].profile;
    const msgData = {
      fromUid: uid,
      fromProfile: { nickName: senderProfile.nickName, avatarUrl: senderProfile.avatarUrl },
      toUid: toUid,
      type: finalType,
      title: title || 'New Message',
      content: content || '',
      payload: payload || {},
      status: 'UNREAD',
      actionStatus: 'PENDING',
      createTime: db.serverDate()
    };
    await db.collection('messages').add({ data: msgData });
    return { success: true };
  } catch (e) { return safeError('sendMessage', e); }
};

const getMessages = async (event) => {
  const wxContext = cloud.getWXContext();  const { limit = 20, offset = 0 } = event; // [Opt] Add pagination support

  try {
    const uid = getUid();
    
    // [Opt] Only fetch essential fields if possible, but for messages we usually need all content
    // Limiting default to 20 instead of 50 to reduce payload size
    const res = await db.collection('messages')
        .where({ toUid: uid })
        .orderBy('createTime', 'desc')
        .skip(offset)
        .limit(limit)
        .get();

    const messages = res.data;
    const linkIds = [];
    messages.forEach(msg => {
      if ((msg.type === 'SHARE' || msg.type === 'sendMessage') && msg.payload && msg.payload.linkId) {
        if (!msg.payload.sceneData) linkIds.push(msg.payload.linkId);
      }
    });
    if (linkIds.length > 0) {
      const tacticsRes = await db.collection('tactics').where({ _id: _.in(linkIds) }).field({ _id: true, sceneData: true }).get();
      const tacticMap = {};
      tacticsRes.data.forEach(t => { tacticMap[t._id] = t.sceneData; });
      messages.forEach(msg => {
        if (msg.payload && msg.payload.linkId) {
          const linkedScene = tacticMap[msg.payload.linkId];
          if (linkedScene) {
            msg.payload.sceneData = linkedScene;
            msg.payload.isExpired = false;
          } else {
            msg.payload.sceneData = null;
            msg.payload.isExpired = true;
          }
        }
      });
    }
    return { success: true, data: messages };
  } catch (e) { return safeError('getMessages', e); }
};

const handleMessageAction = async (event) => {
  const { messageId, action } = event;
  const wxContext = cloud.getWXContext();  try {
    const uid = getUid();
    const msgRes = await db.collection('messages').doc(messageId).get();
    if (msgRes.data.toUid !== uid) return { success: false, errMsg: 'Permission denied' };
    let updateData = {};
    if (action === 'MARK_READ') updateData.status = 'READ';
    else if (action === 'ACCEPT') {
      updateData.actionStatus = 'ACCEPTED';
      updateData.status = 'ARCHIVED';
    } else if (action === 'REJECT') {
      updateData.actionStatus = 'REJECTED';
      updateData.status = 'ARCHIVED';
    }
    await db.collection('messages').doc(messageId).update({ data: updateData });
    return { success: true };
  } catch (e) { return safeError('handleMessageAction', e); }
};

module.exports = {
  sendMessage,
  getMessages,
  handleMessageAction
};