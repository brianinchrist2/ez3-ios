/**
 * File Name: ai2.js
 * Logic: Video Analysis Controller V4 (JSON/URL-based, Analyzer-Bridge V4 API)
 * Version: v 2.1.1
 * Description: Optimized V4 controller with full UID support and restored helpers.
 */

const { db, _, cloud, $ } = require('../utils/db');
const { getUid, generateRequestId, normalizeLevel } = require('../utils/helpers');

const { uploadToR2, fileExistsInR2, deleteFromR2 } = require('../utils/r2-adapter');
const { resolveToR2 } = require('../utils/url-helper');
const { syncFileToR2 } = require('../utils/sync-helper');
const PermissionService = require('../utils/PermissionService');
const axios = require('axios');

const COLLECTION = 'ez_ai_analysis';
const FOLDER_COLLECTION = 'ez_ai_folders';
const CONFIG_COLLECTION = 'system_configs';
const permissionService = new PermissionService();

// ─── Private Helpers ──────────────────────────────────────────────────────────

async function _downloadVideoBuffer(rawUrl) {
  const finalUrl = resolveToR2(rawUrl);
  console.log(`[AI_DOWN] Attempting to download from: ${finalUrl}`);
  console.log(`[AI_DOWN] rawUrl was: ${rawUrl}`);
  try {
    const response = await axios({
      method: 'get',
      url: finalUrl,
      responseType: 'arraybuffer',
      timeout: 45000,
      headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://servicewechat.com/' }
    });
    console.log(`[AI_DOWN] Download success, buffer size: ${response.data?.length || 0} bytes`);
    return response.data;
  } catch (err) {
    console.error(`[AI_DOWN] Download failed: ${err.message}`);
    console.error(`[AI_DOWN] Stack: ${err.stack}`);
    throw err;
  }
}

async function _syncToR2(buffer, rawPath) {
  const fileName = rawPath.split('/').pop() || `video_${Date.now()}.mp4`;
  const r2Path = `ai_analysis_videos/${fileName}`;
  console.log(`[AI_R2] Starting R2 upload: ${r2Path}, buffer size: ${buffer?.length || 0} bytes`);
  try {
    const exists = await fileExistsInR2(r2Path);
    if (exists) {
      console.log(`[AI_R2] Already exists in R2, skipping upload: ${r2Path}`);
      const { config } = require('../utils/r2-adapter');
      return `${config.publicUrl}/${r2Path}`;
    }
    const res = await uploadToR2(buffer, r2Path, 'video/mp4');
    console.log(`[AI_R2] Upload success: ${res.url}`);
    return res.url;
  } catch (err) {
    console.error(`[AI_R2] Upload failed: ${err.message}`);
    console.error(`[AI_R2] R2 path attempted: ${r2Path}`);
    console.error(`[AI_R2] Stack: ${err.stack}`);
    return null;
  }
}

async function _getApiConfig() {
  let res = await db.collection(CONFIG_COLLECTION).where({ key: 'VIDEO_ANALYSIS_TOKEN_V4' }).get();
  if (res.data && res.data.length > 0) {
    const val = res.data[0].value;
    return typeof val === 'object' ? val : { token: val, url: 'https://endzonetactic.com/analyzer-bridge' };
  }
  return { token: '', url: '' };
}

async function _getTemplateConfig() {
  const res = await db.collection(CONFIG_COLLECTION).where({ key: 'AI_ANALYSIS_TEMPLATES' }).get();
  return res.data?.[0] || null;
}

async function _resolvePrompt(templateId, language) {
  const config = await _getTemplateConfig();
  if (!config?.templates?.length) return _getFallbackPrompt(templateId, language);
  const template = config.templates.find(t => t.id === templateId) || config.templates.find(t => t.id === config.defaultTemplateId);
  return template ? _injectLanguageInstruction(template.content, language) : _getFallbackPrompt(templateId, language);
}

function _injectLanguageInstruction(prompt, language) {
  const langMap = { 'en': 'English', 'zh': 'Chinese', 'ja': 'Japanese', 'ko': 'Korean', 'th': 'Thai' };
  return prompt.replace(/\[#language\]/g, langMap[language] || 'English');
}

function _getFallbackPrompt(templateId, language) {
  return _injectLanguageInstruction('Analyze the following video content.', language);
}

function _buildUserQuery(uid) {
  return uid ? { uid } : { _id: '__non_existent__' };
}

async function _callAiApiV4(r2Url, options) {
  const { baseUrl, token, prompt, model, priority } = options;
  const cleanBaseUrl = (baseUrl || '').replace(/\/+$/, '');
  if (!cleanBaseUrl) throw new Error('API Base URL missing');
  const maxLen = 10000;
  const truncated = prompt?.length > maxLen ? prompt.substring(0, maxLen - 3) + '...' : prompt;
  const response = await axios.post(`${cleanBaseUrl}/api/tasks`, { videoUrls: [r2Url], prompt: truncated, model, priority }, {
    headers: { 'Authorization': `Bearer ${token}` },
    timeout: 30000
  });
  return response.data;
}

function _getTierConfig(tier) {
  if (tier === 'advanced' || tier === 'pro') return { model: 'gemini-3-pro-preview', points: 5 };
  return { model: 'gemini-3-flash-preview', points: 1 };
}

function _parseAiResult(rawText) {
  if (!rawText) return { category: 'Else', analysis: '' };
  let cleaned = rawText.trim().replace(/<[^>]*>/g, '');
  const match = cleaned.match(/```(?:json|markdown)?\s*([\s\S]*?)\s*```/i);
  if (match) cleaned = match[1].trim();
  try {
    const parsed = JSON.parse(cleaned);
    return { category: parsed.category || 'Else', analysis: parsed.analysis || cleaned };
  } catch (e) {
    const res = { category: 'Else', analysis: cleaned };
    const cMatch = cleaned.match(/"category"\s*:\s*"([^"]+)"/i);
    if (cMatch) res.category = cMatch[1];
    const aMatch = cleaned.match(/"analysis"\s*:\s*"([\s\S]*?)"(?=\s*[,}\n]|$)/i);
    if (aMatch) res.analysis = aMatch[1].replace(/\\n/g, '\n').replace(/\\"/g, '"');
    return res;
  }
}

// ─── Main Functions ───────────────────────────────────────────────────────────

async function submitAiAnalysis(event) {
  const uid = await getUid();
  const { videoUrl, videoName, tier = 'basic', folderId, priority = 5, template = 'english-30yr-coach', language: eventLang } = event;
  if (!videoUrl) return { success: false, errMsg: 'Missing videoUrl' };
  const requestId = generateRequestId(uid, 'ai.submit');
  let reserved = false;
  let confirmed = false;
  try {
    const { model, points } = _getTierConfig(tier);
    const reserveResult = await permissionService.reserve(uid, 'FEAT_AI_MONTHLY', points, {
      requestId,
      resourceType: 'AI_ANALYSIS'
    });
    if (!reserveResult.allowed) return reserveResult.toErrorResponse();
    reserved = true;

    const { token, url: baseUrl } = await _getApiConfig();
    const r2Url = await syncFileToR2(videoUrl, 'video/mp4', { autoCleanup: true });
    const publicUrl = r2Url || resolveToR2(videoUrl);
    const lang = await _resolveLanguage(eventLang, uid);
    const prompt = await _resolvePrompt(template, lang);
    const apiRes = await _callAiApiV4(publicUrl, { baseUrl, token, prompt, model, priority });
    const res = await db.collection(COLLECTION).add({ data: { uid, name: videoName || 'New Video Analysis', videoUrl, r2Url: r2Url || null, model, points, tier, externalTaskId: apiRes.taskId, status: 'queued', priority, template, prompt, language: lang, result: null, folderId: folderId || null, v: 4, createTime: db.serverDate(), updateTime: db.serverDate() } });

    const confirmResult = await permissionService.confirm(requestId, uid, { resourceId: res._id });
    if (!confirmResult.success) {
      await permissionService.rollback(requestId, uid);
      return { success: false, errCode: 'LIMIT_REACHED', errMsg: confirmResult.errMsg || 'Quota confirm failed' };
    }
    confirmed = true;

    return { success: true, id: res._id, externalTaskId: apiRes.taskId, requestId };
  } catch (error) {
    if (reserved && !confirmed) {
      try {
        await permissionService.rollback(requestId, uid);
      } catch (rollbackErr) {
        console.error('[submitAiAnalysis] rollback failed:', rollbackErr.message, { requestId });
      }
    }
    return { success: false, errMsg: error.message };
  }
}

async function savePendingAnalysis(event) {
  const uid = await getUid();
  const { videoUrl, videoName, folderId, language: eventLang } = event;
  if (!videoUrl) return { success: false, errMsg: 'Missing videoUrl' };
  console.log(`[AI_PENDING] ===== savePendingAnalysis start =====`);
  console.log(`[AI_PENDING] videoUrl: ${videoUrl}`);
  try {
    const lang = await _resolveLanguage(eventLang, uid);

    console.log(`[AI_PENDING] Step1+2: Syncing from TCB to R2 (with auto-cleanup)...`);
    const r2Url = await syncFileToR2(videoUrl, 'video/mp4', { autoCleanup: true });
    console.log(`[AI_PENDING] Step1+2: R2 sync result: ${r2Url || 'FAILED (null)'}`);

    if (!r2Url) {
      console.error('[AI_PENDING] ⚠️ R2 sync failed — video will remain in TCB only');
    }

    console.log(`[AI_PENDING] Step3: Saving to MongoDB...`);
    const res = await db.collection(COLLECTION).add({ data: { uid, name: videoName || 'New Video Analysis', videoUrl, r2Url: r2Url || null, model: 'gemini-3-flash-preview', status: 'pending', priority: 5, template: 'default', language: lang, result: null, folderId: folderId || null, v: 4, createTime: db.serverDate(), updateTime: db.serverDate() } });
    console.log(`[AI_PENDING] Step3: MongoDB saved, id: ${res._id}`);

    console.log(`[AI_PENDING] ===== savePendingAnalysis complete =====`);
    return { success: true, id: res._id, r2Url };
  } catch (error) { return { success: false, errMsg: 'Failed to save task', detail: error.message }; }
}

async function startAnalysis(event) {
  const uid = await getUid();
  const { id, tier = 'basic' } = event;
  if (!id) return { success: false, errMsg: 'Missing id' };
  const requestId = generateRequestId(uid, `ai.start.${id}`);
  let reserved = false;
  let confirmed = false;
  try {
    const taskRes = await db.collection(COLLECTION).doc(id).get();
    const task = taskRes.data;
    if (!task) return { success: false, errMsg: 'Task not found' };
    if (uid !== task.uid || task.status !== 'pending') return { success: false, errMsg: 'Invalid task' };
    const { model, points } = _getTierConfig(tier);

    const reserveResult = await permissionService.reserve(uid, 'FEAT_AI_MONTHLY', points, {
      requestId,
      resourceType: 'AI_ANALYSIS'
    });
    if (!reserveResult.allowed) return reserveResult.toErrorResponse();
    reserved = true;

    const { token, url: baseUrl } = await _getApiConfig();
    const r2Url = task.r2Url || await syncFileToR2(task.videoUrl, 'video/mp4', { autoCleanup: true });
    const publicUrl = r2Url || resolveToR2(task.videoUrl);
    const prompt = await _resolvePrompt(task.template || 'english-30yr-coach', task.language || 'en');
    const apiRes = await _callAiApiV4(publicUrl, { baseUrl, token, prompt, model, priority: task.priority || 5 });
    await db.collection(COLLECTION).doc(id).update({ data: { externalTaskId: apiRes.taskId, status: 'queued', model, points, tier, prompt, r2Url: r2Url || null, uid, v: 4, updateTime: db.serverDate() } });

    const confirmResult = await permissionService.confirm(requestId, uid, { resourceId: id });
    if (!confirmResult.success) {
      await permissionService.rollback(requestId, uid);
      return { success: false, errCode: 'LIMIT_REACHED', errMsg: confirmResult.errMsg || 'Quota confirm failed' };
    }
    confirmed = true;

    return { success: true, externalTaskId: apiRes.taskId, requestId };
  } catch (error) {
    if (reserved && !confirmed) {
      try {
        await permissionService.rollback(requestId, uid);
      } catch (rollbackErr) {
        console.error('[startAnalysis] rollback failed:', rollbackErr.message, { requestId });
      }
    }
    return { success: false, errMsg: error.message };
  }
}

async function getAiAnalysisDetail(event) {
  const { id } = event;
  if (!id) return { success: false, errMsg: 'Missing id' };
  try {
    const taskRes = await db.collection(COLLECTION).doc(id).get();
    const task = taskRes.data;
    if (!task || task.status === 'completed' || task.status === 'failed' || !task.externalTaskId) return { success: true, data: task || {} };
    const { token, url: baseUrl } = await _getApiConfig();
    if (!baseUrl) return { success: true, data: task };
    const cleanUrl = baseUrl.replace(/\/+$/, '');
    const statusRes = await axios.get(`${cleanUrl}/api/tasks/${task.externalTaskId}`, { headers: { 'Authorization': `Bearer ${token}` } });
    const remoteStatus = statusRes.data.status;
    let upData = { status: remoteStatus, updateTime: db.serverDate() };
    if (remoteStatus === 'completed') {
      const resRes = await axios.get(`${cleanUrl}/api/tasks/${task.externalTaskId}/results`, { headers: { 'Authorization': `Bearer ${token}` } });
      const parsed = _parseAiResult(resRes.data.results?.analysis);
      upData.result = parsed.analysis; upData.category = parsed.category;
      if (resRes.data.usage) upData.usage = resRes.data.usage;
    }
    await db.collection(COLLECTION).doc(id).update({ data: upData });
    return { success: true, data: { ...task, ...upData } };
  } catch (error) { return { success: true, data: {}, syncError: error.message }; }
}

async function getAiAnalysisList(event) {
  const uid = await getUid();
  const { folderId } = event;
  try {
    const quotaInfo = await permissionService.check(uid, 'FEAT_AI_MONTHLY');

    // 如果调用方没有指定 clipSource，默认排除 tournament_hud 来源的记录
    // 避免赛事录制的 clips 污染普通 AI 分析页面
    const clipSourceFilter = event.clipSource !== undefined
      ? { clipSource: event.clipSource }
      : { clipSource: _.neq('tournament_hud') };

    const folderFilter = folderId ? { folderId } : { folderId: _.or([_.eq(null), _.exists(false)]) };
    const query = _.and([_buildUserQuery(uid), folderFilter, clipSourceFilter]);
    const listRes = await db.collection(COLLECTION).where(query).orderBy('createTime', 'desc').get();
    let list = listRes.data;
    const active = list.filter(t => t.status === 'queued' || t.status === 'processing');
    if (active.length > 0) {
      for (const t of active.slice(0, 3)) await getAiAnalysisDetail({ id: t._id }).catch(() => {});
      const ref = await db.collection(COLLECTION).where(query).orderBy('createTime', 'desc').get();
      list = ref.data;
    }

    const userDoc = (await db.collection('users').where({ uid }).field({ account_level: true, bonus_ai_points: true }).get()).data[0];

    // Maintain response compatibility for frontend
    return {
      success: true,
      list,
      quotaInfo: {
        used: quotaInfo.current,
        limit: quotaInfo.max,
        level: normalizeLevel(userDoc?.account_level),
        bonusRemaining: userDoc?.bonus_ai_points || 0  // 新增：bonus 点数余额
      }
    };
  } catch (e) { return { success: false, errMsg: e.message }; }
}

async function _getUserLanguage(uid) {
  try {
    const res = await db.collection('users').where(_buildUserQuery(uid)).get();
    return res.data?.[0]?.settings?.language || 'en';
  } catch (e) { return 'en'; }
}

async function _resolveLanguage(eventLang, uid) {
  const s = ['zh', 'en', 'ja', 'ko', 'th'];
  if (eventLang && s.includes(String(eventLang).substring(0, 2))) return String(eventLang).substring(0, 2);
  return await _getUserLanguage(uid);
}

// ─── Folder & Analysis Management ────────────────────────────────────────────

async function deleteAiAnalysis(event) {
  const { id } = event;
  if (!id) return { success: false, errMsg: 'Missing id' };

  const uid = await getUid();
  try {
    const taskRes = await db.collection(COLLECTION).doc(id).get();
    const task = taskRes.data;
    if (!task) return { success: false, errMsg: 'Task not found' };

    if (task.uid !== uid) return { success: false, errCode: 'PERMISSION_DENIED' };

    const res = await db.collection(COLLECTION).doc(id).remove();
    let removed = res.stats?.removed || res.deletedCount || 0;

    if (removed > 0 && task && task.r2Url) {
      const fileName = task.videoUrl.split('/').pop();
      if (fileName) deleteFromR2(`ai_analysis_videos/${fileName}`).catch(() => {});
    }

    return { success: true };
  } catch (e) {
    console.error('[AI_DELETE] Error:', e.message);
    return { success: false, errMsg: 'Internal delete failure', detail: e.message };
  }
}

async function createAiFolder(event) {
  const uid = await getUid();
  const { name, parentId = null } = event;
  const res = await db.collection(FOLDER_COLLECTION).add({
    data: { uid, name, parentId, createTime: db.serverDate() }
  });
  return { success: true, id: res._id };
}

async function getAiFolders(event) {
  try {
    const uid = await getUid();
    const { parentId = null } = event;
    const res = await db.collection(FOLDER_COLLECTION)
      .where(_.and([ _buildUserQuery(uid), { parentId } ]))
      .orderBy('createTime', 'desc')
      .get();
    return { success: true, list: res.data };
  } catch (e) { return { success: false, errMsg: e.message }; }
}

async function deleteAiFolder(event) {
  const { id } = event;
  if (!id) return { success: false, errMsg: 'Missing id' };
  const uid = await getUid();

  const folderRes = await db.collection(FOLDER_COLLECTION).doc(id).get();
  const folder = folderRes.data;
  if (!folder) return { success: false, errMsg: 'Folder not found' };

  if (folder.uid !== uid) return { success: false, errCode: 'PERMISSION_DENIED' };

  const parentId = folder.parentId || null;

  await db.collection(COLLECTION)
    .where(_.and([_buildUserQuery(uid), { folderId: id }]))
    .update({ data: { folderId: parentId } });

  await db.collection(FOLDER_COLLECTION).doc(id).remove();
  return { success: true };
}

async function moveAiAnalysis(event) {
  const { id, targetFolderId } = event;
  if (!id) return { success: false, errMsg: 'Missing id' };
  const uid = await getUid();

  const rec = await db.collection(COLLECTION).doc(id).get();
  const task = rec.data;
  if (!task) return { success: false, errMsg: 'Task not found' };

  if (task.uid !== uid) return { success: false, errCode: 'PERMISSION_DENIED' };

  await db.collection(COLLECTION).doc(id).update({ data: { folderId: targetFolderId || null } });
  return { success: true };
}

async function moveAiFolder(event) {
  const { id, targetFolderId } = event;
  if (!id) return { success: false, errMsg: 'Missing id' };
  const uid = await getUid();

  const folderRes = await db.collection(FOLDER_COLLECTION).doc(id).get();
  const folder = folderRes.data;
  if (!folder) return { success: false, errMsg: 'Folder not found' };

  if (folder.uid !== uid) return { success: false, errCode: 'PERMISSION_DENIED' };

  await db.collection(FOLDER_COLLECTION).doc(id).update({ data: { parentId: targetFolderId || null } });
  return { success: true };
}

async function updateAiAnalysis(event) {
  const { id, name, color } = event;
  const uid = await getUid();

  const taskRes = await db.collection(COLLECTION).doc(id).get();
  const task = taskRes.data;
  if (!task) return { success: false, errMsg: 'Task not found' };

  if (task.uid !== uid) return { success: false, errCode: 'PERMISSION_DENIED' };

  const updateData = {};
  if (name) updateData.name = name;
  if (color) updateData.color = color;
  await db.collection(COLLECTION).doc(id).update({ data: updateData });
  return { success: true };
}

module.exports = {
  submitAiAnalysis, getAiAnalysisDetail, getAiAnalysisList, deleteAiAnalysis,
  createAiFolder, getAiFolders, deleteAiFolder, moveAiAnalysis, moveAiFolder,
  updateAiAnalysis, savePendingAnalysis, startAnalysis
};
