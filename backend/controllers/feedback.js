/**
 * File Name: feedback.js
 * File Path: cloudfunctions/endzoneFunctions/controllers/feedback.js
 * Version: v 1.0.0
 * Description: Feedback submission and retrieval controller.
 */
const { cloud, db } = require('../utils/db');
const { safeError } = require('../utils/helpers');
const FeedbackModel = require('../models/FeedbackModel');

const submitFeedback = async (event) => {
  const { content, images = [], contactInfo = '' } = event;

  if (!content || content.trim().length === 0) {
    return { success: false, errCode: 'INVALID_PARAM', errMsg: 'Content is required' };
  }

  if (content.length > 2000) {
    return { success: false, errCode: 'INVALID_PARAM', errMsg: 'Content exceeds 2000 characters' };
  }

  if (!Array.isArray(images)) {
    return { success: false, errCode: 'INVALID_PARAM', errMsg: 'images must be an array' };
  }

  if (images.length > 9) {
    return { success: false, errCode: 'INVALID_PARAM', errMsg: 'Max 9 images allowed' };
  }

  const wxContext = cloud.getWXContext();
  const uid = wxContext.UID;

  try {
    if (!uid) {
      return { success: false, errCode: 'UNAUTHORIZED', errMsg: 'User not authenticated' };
    }

    const userRes = await db.collection('users').where({ uid }).get();
    const senderProfile = userRes.data[0]?.profile || {};

    const feedbackId = await FeedbackModel.create({
      uid,
      content: content.trim(),
      images,
      contactInfo: contactInfo.trim(),
      fromProfile: {
        nickName: senderProfile.nickName || 'Anonymous',
        avatarUrl: senderProfile.avatarUrl || ''
      }
    });

    return { success: true, feedbackId };
  } catch (e) {
    return safeError('submitFeedback', e);
  }
};

const getMyFeedbackList = async (event) => {
  const { limit = 10, offset = 0 } = event;

  const wxContext = cloud.getWXContext();
  const uid = wxContext.UID;

  try {
    if (!uid) {
      return { success: false, errCode: 'UNAUTHORIZED', errMsg: 'User not authenticated' };
    }

    const result = await FeedbackModel.getByUid(uid, limit, offset);
    return { success: true, data: result.data, total: result.total };
  } catch (e) {
    return safeError('getMyFeedbackList', e);
  }
};

module.exports = {
  submitFeedback,
  getMyFeedbackList
};
