/**
 * File Name: tactic.js
 * File Path: cloudfunctions/endzoneFunctions/controllers/tactic.js
 * Version: v 3.1.0
 * Version Notes:
 * 1. [Refactor] 引入 TacticModel 实现高程度封装 (DAO Pattern)。
 * 2. [Architecture] 控制器专注于业务逻辑 (Permissions, Limits)，数据层专注于 DB 操作。
 * 3. [Feature] 新增手绘图导入战术功能 (importTacticFromImage / importTacticStatus / convertToSceneData)。
 */
const { cloud, db, _ } = require('../utils/db');
const { getUid, getSafeUserUid, getLevelConfig, isAccountActive, generateRequestId } = require('../utils/helpers');
const { convertCloudUrls } = require('../utils/url-helper');
const { syncFileToR2, syncFileToR2Now } = require('../utils/sync-helper');
const { getWxaCode } = require('../utils/wechat-api');
const axios = require('axios');
const FormData = require('form-data');
const { v4: uuidv4 } = require('uuid');
// AJV removed: all versions use new Function() which Cloudflare Workers disallows.

const TacticModel = require('../models/TacticModel');
const UserModel = require('../models/UserModel');
const ERR = require('../utils/error-codes');
const PermissionService = require('../utils/PermissionService');

const permissionService = new PermissionService();

/**
 * AI 模型配置（从 system_configs 数据库读取，缓存 1 小时）
 * Fallback 到环境变量，最后降级到硬编码默认值
 */
let _aiConfigCache = null;
let _aiConfigCacheTime = 0;
const AI_CONFIG_CACHE_TTL = 3600000; // 1 小时

const _getAIConfig = async () => {
  const now = Date.now();
  if (_aiConfigCache && (now - _aiConfigCacheTime) < AI_CONFIG_CACHE_TTL) {
    return _aiConfigCache;
  }

  const config = {
    model: process.env.TACTIC_IMPORT_AI_MODEL || 'gemini-3-flash-preview',
    tier: process.env.TACTIC_IMPORT_AI_TIER || 'paid',
    token: process.env.TACTIC_BRIDGE_TOKEN || ''
  };

  try {
    // 并行读取三个配置
    const [modelRes, tierRes, tokenRes] = await Promise.all([
      db.collection('system_configs').doc('tactic_import_ai_model').get().catch(() => ({})),
      db.collection('system_configs').doc('tactic_import_ai_tier').get().catch(() => ({})),
      db.collection('system_configs').doc('tactic_bridge_token').get().catch(() => ({}))
    ]);

    if (modelRes.data?.value) config.model = modelRes.data.value;
    if (tierRes.data?.value) config.tier = tierRes.data.value;
    // 跳过占位符 token，保留 env var 中的真实 token
    const _PLACEHOLDER = 'default-token-placeholder';
    if (tokenRes.data?.value && tokenRes.data.value !== _PLACEHOLDER) {
      config.token = tokenRes.data.value;
    }

    _aiConfigCache = config;
    _aiConfigCacheTime = now;
    console.log(`[importTacticFromImage] Loaded AI config from DB (${config.model}, ${config.tier} tier)`);
  } catch (err) {
    console.warn('[importTacticFromImage] Failed to read AI config from DB:', err.message);
    console.log('[importTacticFromImage] Using fallback from env vars');
  }

  return config;
};

/**
 * 从 system_configs 读取 Prompt（缓存 1 小时）
 * 降级方案：若 DB 中无此配置，使用硬编码的默认 Prompt
 */
let _promptCache = null;
let _promptCacheTime = 0;
const PROMPT_CACHE_TTL = 3600000; // 1 小时

const _getImportPrompt = async () => {
  const now = Date.now();
  if (_promptCache && (now - _promptCacheTime) < PROMPT_CACHE_TTL) {
    return _promptCache;
  }

  try {
    // 尝试按文档 ID 直接读取（生产环境最快）
    const docRes = await db.collection('system_configs').doc('tactic_import_prompt').get();
    if (docRes.data && docRes.data.value) {
      _promptCache = docRes.data.value;
      _promptCacheTime = now;
      console.log('[importTacticFromImage] Loaded prompt from DB by ID (1h cache)');
      return _promptCache;
    }

    // 备选：按 key 查询（兼容测试环境）
    const res = await db.collection('system_configs').where({ key: 'TACTIC_IMPORT_PROMPT' }).get();
    if (res.data && res.data.length > 0 && res.data[0].value) {
      _promptCache = res.data[0].value;
      _promptCacheTime = now;
      console.log('[importTacticFromImage] Loaded prompt from DB by key (1h cache)');
      return _promptCache;
    }
  } catch (err) {
    console.warn('[importTacticFromImage] Failed to read prompt from DB:', err.message);
  }

  // 降级到硬编码默认值
  console.log('[importTacticFromImage] Using fallback hardcoded prompt');
  return TACTIC_SCAN_PROMPT_DEFAULT;
};

/**
 * 保存战术 (创建/更新)
 */
const saveTactic = async (event) => {
  const wxContext = cloud.getWXContext();
  const uid = wxContext.UID;
  const { id, title, tacticType, sceneData, previewColor, thumbnailUrl, folderId, linkId, allowCopy } = event;

  try {
    if (!uid) return { success: false, errCode: ERR.USER_NOT_FOUND };

    // [Sync] Save path: sync to R2 now, best-effort TCB cleanup
    // strictCleanup is intentionally NOT used — TCB delete failures (e.g. 502) must not
    // block the save operation when R2 upload already succeeded.
    if (thumbnailUrl && typeof thumbnailUrl === 'string' && !thumbnailUrl.startsWith('http')) {
        try {
          await syncFileToR2Now(thumbnailUrl, undefined, { strictCleanup: false });
        } catch (e) {
          console.warn('[SYNC] saveTactic thumbnail sync failed (R2 upload error):', e.message);
          return { success: false, errCode: ERR.SYSTEM_ERROR, errMsg: 'Thumbnail sync failed' };
        }
    }

    // --- CASE 1: CREATE NEW TACTIC ---
    if (!id) {
      const requestId = generateRequestId(uid, 'tactic.save');
      let reserved = false;
      let confirmed = false;

      const reserveResult = await permissionService.reserve(uid, 'FEAT_TACTIC', 1, {
        requestId,
        resourceType: 'TACTIC'
      });
      if (!reserveResult.allowed) return reserveResult.toErrorResponse();
      reserved = true;

      // 2. 构造数据
      const newTactic = {
        uid: uid,           // Unified UID field
        userId: uid,        // Legacy alias used by TacticModel
        title: title || 'UNTITLED',
        type: tacticType || '5v5',
        linkId: linkId || null,
        sceneData: linkId ? null : (sceneData || {}),
        previewColor: previewColor || '#00F5FF',
        thumbnailUrl: thumbnailUrl || '',
        folderId: folderId || null,
        allowCopy: !!allowCopy
      };

      try {
        // 3. 数据持久化
        const { id: newId, updateTime } = await TacticModel.create(newTactic);
        if (folderId) {
          await TacticModel.updateFolderLink(newId, null, folderId);
        }

        const confirmResult = await permissionService.confirm(requestId, uid, { resourceId: newId });
        if (!confirmResult.success) {
          await permissionService.rollback(requestId, uid);
          return {
            success: false,
            errCode: ERR.LIMIT_REACHED,
            errMsg: confirmResult.errMsg || 'Quota confirm failed'
          };
        }
        confirmed = true;

        return { success: true, id: newId, updateTime, requestId };
      } catch (createErr) {
        if (reserved && !confirmed) {
          try {
            await permissionService.rollback(requestId, uid);
          } catch (rollbackErr) {
            console.error('[saveTactic] rollback failed:', rollbackErr.message, { requestId });
          }
        }
        throw createErr;
      }
    }

    // --- CASE 2: UPDATE EXISTING TACTIC ---
    // 1. 权限校验
    const oldTactic = await TacticModel.getById(id);
    if (!oldTactic) return { success: false, errCode: ERR.NOT_FOUND };

    if (uid !== oldTactic.userId) return { success: false, errCode: ERR.PERMISSION_DENIED };

    // 2. 构造更新数据
    const updateData = { title, userId: uid, uid: uid }; // Ensure identity is refreshed
    
    if (!oldTactic.linkId && sceneData) updateData.sceneData = sceneData; // 引用战术不可修改场景
    if (previewColor) updateData.previewColor = previewColor;
    if (thumbnailUrl) updateData.thumbnailUrl = thumbnailUrl;
    if (folderId !== undefined) updateData.folderId = folderId;
    if (allowCopy !== undefined) updateData.allowCopy = allowCopy;

    // 3. 数据持久化
    const serverUpdateTime = await TacticModel.update(id, updateData);

    // 4. 关联文件夹变更
    if (folderId !== undefined && folderId !== oldTactic.folderId) {
      await TacticModel.updateFolderLink(id, oldTactic.folderId, folderId);
    }

    return { success: true, id, updateTime: serverUpdateTime };

  } catch (e) {
    return { success: false, errMsg: e.message };
  }
};

/**
 * 获取我的战术列表
 */
const getTactics = async (event) => {
  const wxContext = cloud.getWXContext();
  const uid = wxContext.UID;
  const { targetUid } = event; 

  try {
    const queryUid = targetUid || uid;
    
    // 验证 queryUid
    if (!queryUid || typeof queryUid !== 'string') {
      return { success: false, errMsg: 'Invalid user ID', errorCode: 'INVALID_USER_ID' };
    }
    
    // 检查是否包含特殊字符
    if (queryUid.includes('$')) {
      return { success: false, errMsg: 'Illegal user ID format', errorCode: 'INVALID_USER_ID_FORMAT' };
    }
    
    // 1. 获取基础列表
    let myTactics = await TacticModel.listByUser(queryUid);

    // 2. 处理引用战术 (Hydrate Linked Tactics)
    const linkIds = myTactics.filter(t => t.linkId).map(t => t.linkId);
    
    if (linkIds.length > 0) {
      const sourceList = await TacticModel.getByIds(linkIds);
      const sourceMap = {};
      sourceList.forEach(s => { sourceMap[s._id] = s; });

      myTactics = myTactics.map(t => {
        if (t.linkId) {
          const s = sourceMap[t.linkId];
          if (s) {
            return {
              ...t,
              // sceneData excluded from list response — loaded separately via tactic.getDetail
              isLink: true,
              originalOwnerId: s.userId,
              thumbnailUrl: s.thumbnailUrl, // Use original thumbnail
              allowCopy: s.allowCopy
            };
          } else {
            return { ...t, isLink: true, isExpired: true };
          }
        }
        return t;
      });
    }

    // 3. 转换云链接
    myTactics = await convertCloudUrls(cloud, myTactics, 'thumbnailUrl');

    // [Lazy Sync] Background migrate thumbnails to R2
    myTactics.forEach(t => {
        const thumb = t.thumbnailUrl;
        if (thumb && typeof thumb === 'string' && !thumb.startsWith('http')) {
            syncFileToR2(thumb, undefined, { autoCleanup: true }).catch(e => console.warn('[SYNC] getTactics thumbnail:', e.message));
        }
    });

    // 4. 获取文件夹 (暂不封装 FolderModel，直接查询)
    const cleanQueryUid = queryUid && typeof queryUid === 'string' ? queryUid.trim() : '';
    
    // 支持 UID 和 OpenID (通过 getSafeUserUid 转换后的结果在 db.js 中已经是 UID)
    const folderQueryCondition = { userId: cleanQueryUid, deletedAt: _.exists(false) };
    
    const foldersRes = await db.collection('folders').where(folderQueryCondition).get();
    
    // In-memory sort
    if (foldersRes.data) {
        foldersRes.data.sort((a, b) => {
            const tA = a.createTime instanceof Date ? a.createTime.getTime() : (new Date(a.createTime).getTime() || 0);
            const tB = b.createTime instanceof Date ? b.createTime.getTime() : (new Date(b.createTime).getTime() || 0);
            return tB - tA;
        });
    }

    // 5. 确保返回的数据是 JSON 可序列化的
    const cleanTactics = myTactics.map(tactic => {
      const clean = { ...tactic };
      Object.keys(clean).forEach(key => {
        const value = clean[key];
        if (value instanceof Date) clean[key] = value.toISOString();
        else if (value && typeof value === 'object' && !Array.isArray(value) && value.constructor && value.constructor.name !== 'Object') {
          try { clean[key] = JSON.stringify(value); } catch { clean[key] = String(value); }
        }
      });
      return clean;
    });

    const cleanFolders = foldersRes.data.map(folder => {
      const clean = { ...folder };
      Object.keys(clean).forEach(key => {
        const value = clean[key];
        if (value instanceof Date) clean[key] = value.toISOString();
      });
      return clean;
    });

    return { success: true, data: cleanTactics, folders: cleanFolders };

  } catch (e) {
    return { success: false, errMsg: e.message };
  }
};

/**
 * 获取战术详情
 */
const getTacticDetail = async (event) => {
  const { id } = event;
  try {
    let tactic = await TacticModel.getById(id);
    if (!tactic) return { success: false, errMsg: 'Not Found' };

    // 处理引用链
    if (tactic.linkId) {
      const sourceTactic = await TacticModel.getById(tactic.linkId);
      if (sourceTactic) {
        tactic.sceneData = sourceTactic.sceneData;
        tactic.isLink = true;
        tactic.allowCopy = sourceTactic.allowCopy;
        tactic.thumbnailUrl = sourceTactic.thumbnailUrl;
      } else {
        tactic.isExpired = true;
        tactic.isLink = true;
      }
    }

    // [Lazy Sync] Background migrate thumbnail to R2
    const thumb = tactic.thumbnailUrl;
    if (thumb && !thumb.startsWith('http')) {
        syncFileToR2(thumb, undefined, { autoCleanup: true }).catch(e => console.warn('[SYNC] getTacticDetail thumbnail:', e.message));
    }

    tactic = await convertCloudUrls(cloud, tactic, 'thumbnailUrl');
    return { success: true, data: tactic };
  } catch (e) {
    return { success: false, errMsg: e.message };
  }
};

/**
 * 删除战术
 */
const deleteTactic = async (event) => {
  const { id } = event;
  const wxContext = cloud.getWXContext();
  const uid = wxContext.UID;

  try {
    const t = await TacticModel.getById(id);
    if (t) {
      // Ownership check
      if (uid !== t.userId) return { success: false, errCode: ERR.PERMISSION_DENIED };

      // 1. 移除文件夹关联
      await TacticModel.removeFromFolder(id, t.folderId);
      
      // 2. 级联操作
      await db.collection('team_library').where({ tacticId: id }).update({
        data: { deletedAt: db.serverDate(), updateTime: db.serverDate(), status: 'DELETED' }
      });
      await db.collection('public_library').where({ tacticId: id }).remove();

      // 3. 删除本体 (软删除)
      await TacticModel.softDelete(id);
    }
    return { success: true };
  } catch (e) {
    return { success: false, errMsg: e.message };
  }
};

/**
 * 移动战术到文件夹
 */
const moveTactic = async (event) => {
  const { id, folderId } = event;
  const wxContext = cloud.getWXContext();
  const uid = wxContext.UID;

  try {
    const t = await TacticModel.getById(id);
    if (!t) return { success: false, errMsg: 'Not Found' };

    if (uid !== t.userId) return { success: false, errCode: ERR.PERMISSION_DENIED };

    // Atomically update folder links
    await TacticModel.updateFolderLink(id, t.folderId, folderId);
    
    // Update tactic self
    await TacticModel.update(id, { folderId: folderId || null });
    
    return { success: true };
  } catch (e) {
    return { success: false, errMsg: e.message };
  }
};

/**
 * 复制战术 (建立副本)
 */
const duplicateTactic = async (event) => {
  const wxContext = cloud.getWXContext();
  const uid = wxContext.UID;
  const { id } = event;

  if (!id) return { success: false, errMsg: 'Missing ID' };

  try {
    if (!uid) return { success: false, errCode: ERR.USER_NOT_FOUND };
    const requestId = generateRequestId(uid, 'tactic.duplicate');
    let reserved = false;
    let confirmed = false;
    
    // 1. 获取原战术
    const oldTactic = await TacticModel.getById(id);
    if (!oldTactic) return { success: false, errMsg: 'Tactic not found' };

    // 2. 权限校验
    if (uid !== oldTactic.userId) return { success: false, errCode: ERR.PERMISSION_DENIED };

    // 3. 原子配额预占
    const reserveResult = await permissionService.reserve(uid, 'FEAT_TACTIC', 1, {
      requestId,
      resourceType: 'TACTIC'
    });
    if (!reserveResult.allowed) return reserveResult.toErrorResponse();
    reserved = true;

    // 4. 构造新数据
    const newTacticData = {
      uid: uid,
      userId: uid,
      title: `${oldTactic.title} (Copy)`,
      type: oldTactic.type || '5v5',
      sceneData: oldTactic.linkId ? null : (oldTactic.sceneData || {}),
      previewColor: oldTactic.previewColor || '#00F5FF',
      thumbnailUrl: oldTactic.thumbnailUrl || '',
      folderId: oldTactic.folderId || null,
      allowCopy: !!oldTactic.allowCopy,
      linkId: oldTactic.linkId || null
    };

    try {
      // 5. 数据持久化
      const { id: newId } = await TacticModel.create(newTacticData);

      // 6. 关联文件夹
      if (newTacticData.folderId) {
        await TacticModel.updateFolderLink(newId, null, newTacticData.folderId);
      }

      const confirmResult = await permissionService.confirm(requestId, uid, { resourceId: newId });
      if (!confirmResult.success) {
        await permissionService.rollback(requestId, uid);
        return {
          success: false,
          errCode: ERR.LIMIT_REACHED,
          errMsg: confirmResult.errMsg || 'Quota confirm failed'
        };
      }
      confirmed = true;

      return { success: true, id: newId, requestId };
    } catch (dupErr) {
      if (reserved && !confirmed) {
        try {
          await permissionService.rollback(requestId, uid);
        } catch (rollbackErr) {
          console.error('[duplicateTactic] rollback failed:', rollbackErr.message, { requestId });
        }
      }
      throw dupErr;
    }

  } catch (e) {
    console.error('[duplicateTactic] Error:', e);
    return { success: false, errMsg: e.message };
  }
};

/**
 * 检查战术配额
 */
const checkQuota = async (event) => {
  const wxContext = cloud.getWXContext();
  const uid = wxContext.UID;
  try {
    if (!uid) return { success: false, errCode: ERR.USER_NOT_FOUND };

    const quotaInfo = await permissionService.check(uid, 'FEAT_TACTIC');
    
    // For UI display, we still need the user level
    const userRes = await db.collection('users').where({ uid }).field({ account_level: true }).get();
    const userLevel = userRes.data[0]?.account_level || 'BASIC';

    return { 
      success: true, 
      isReached: quotaInfo.current >= quotaInfo.max,
      limit: quotaInfo.max, 
      used: quotaInfo.current,
      userLevel 
    };
  } catch (e) {
    return { success: false, errMsg: e.message };
  }
};

const getShareLink = async (event) => {
  const { tacticId } = event;
  return getWxaCode({
    scene: `id=${tacticId}`,
    page: 'pages/index/index',
    envVersion: 'release'
  });
};

/**
 * 获取战术公开预览 (无需鉴权)
 * Returns only public-safe metadata. sceneData is deliberately excluded.
 */
const getSharePreview = async (event) => {
  const { tacticId } = event || {};
  if (!tacticId) {
    return { success: false, errCode: 'TACTIC_NOT_FOUND', errMsg: 'Missing tacticId' };
  }
  try {
    const tactic = await TacticModel.getById(tacticId);
    if (!tactic) {
      return { success: false, errCode: 'TACTIC_NOT_FOUND', errMsg: 'Tactic not found' };
    }

    // Resolve creator info — best-effort; missing creator is non-fatal
    let creator = { nickname: '', avatarUrl: '' };
    const creatorUid = tactic.uid || tactic.userId;
    if (creatorUid) {
      try {
        const user = await UserModel.getByUid(creatorUid);
        if (user) {
          const rawAvatar = user.profile?.avatarUrl || user.avatarUrl || '';
          creator = {
            nickname: user.profile?.nickName || user.nickName || user.nickname || '',
            avatarUrl: rawAvatar,
          };
        }
      } catch (userErr) {
        console.warn('[getSharePreview] creator lookup failed:', userErr.message);
      }
    }

    // Build public-safe preview — never include sceneData
    const preview = {
      _id: tactic._id || tacticId,
      title: tactic.title || '',
      thumbnailUrl: tactic.thumbnailUrl || '',
      type: tactic.type || '5v5',
      createTime: tactic.createTime || null,
      creator,
    };

    return { success: true, data: preview };
  } catch (e) {
    console.error('[getSharePreview] Error:', e.message);
    return { success: false, errCode: ERR.SYSTEM_ERROR, errMsg: e.message };
  }
};

// ─── 手绘图导入：常量 ─────────────────────────────────────────────────────────

const TACTIC_SCAN_PROMPT_DEFAULT = `You are a deterministic JSON-only parser for hand-drawn 5v5 football play diagrams. Output ONE RFC 8259 JSON object. No markdown, no prose, no comments.

COORDINATE SYSTEM: x=0.0 left, x=1.0 right, y=0.0 top, y=1.0 bottom. Round to 3 decimals.

PLAYERS (exactly 5): o_qb (furthest behind LOS), o_c (center/midpoint of LOS), o_x (leftmost LOS), o_y (adjacent to center), o_z (rightmost LOS).

ROUTES (non-QB only): go|out|in|curl|cross|slant|flat|screen. NEVER emit o_qb in routes[]. Omit o_c unless a clear non-snap arrow extends >0.08 past LOS.

PASS ARROW: If a line originates at o_qb and crosses the LOS toward a receiver, emit "pass":{"from":"o_qb","to":"<id>","points":[{"x":<qb_x>,"y":<qb_y>},{"x":<end_x>,"y":<end_y>}],"confidence":<0-1>}. Omit "pass" entirely if no pass arrow is drawn.

OUTPUT: {"los_y_normalized":<0-1>,"attack_direction":"up|down|left|right","players":[{"id":"o_qb|o_c|o_x|o_y|o_z","x":<0-1>,"y":<0-1>,"confidence":<0-1>}],"routes":[{"player_id":"o_c|o_x|o_y|o_z","shape":"<shape>","confidence":<0-1>}],"pass":{optional},"overall_confidence":<0-1>}`;

const AI_OUTPUT_SCHEMA = {
  type: 'object',
  required: ['los_y_normalized', 'attack_direction', 'players'],
  properties: {
    los_y_normalized: { type: 'number', minimum: 0, maximum: 1 },
    attack_direction: { type: 'string', enum: ['up', 'down', 'left', 'right'] },
    players: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        required: ['id', 'x', 'y'],
        properties: {
          id: { type: 'string' },
          x: { type: 'number' },
          y: { type: 'number' }
        }
      }
    }
  }
};

// Hand-written validator replacing AJV (avoids new Function() code generation)
const validateAiOutput = (data) => {
  validateAiOutput.errors = null;
  if (!data || typeof data !== 'object') return false;
  if (typeof data.los_y_normalized !== 'number' || data.los_y_normalized < 0 || data.los_y_normalized > 1) return false;
  if (!['up', 'down', 'left', 'right'].includes(data.attack_direction)) return false;
  if (!Array.isArray(data.players) || data.players.length < 1) return false;
  for (const p of data.players) {
    if (!p || typeof p !== 'object') return false;
    if (typeof p.id !== 'string' || typeof p.x !== 'number' || typeof p.y !== 'number') return false;
  }
  return true;
};

// ─── 手绘图导入：坐标转换 ──────────────────────────────────────────────────────

/**
 * 将 AI 输出的归一化坐标转换为场地坐标 (sceneData 格式)
 * @param {Object} aiJson - AI 解析结果
 * @param {string} tacticType - '5v5' | '11v11'
 * @returns {Object} sceneData
 */
const convertToSceneData = (aiJson, tacticType) => {
  const fieldWidth = tacticType === '11v11' ? 53.3 : 25;
  const losYard = 35;
  const rushLineYard = 28;
  const yardPerUnit = 20;
  const losNorm = aiJson.los_y_normalized;
  const attackUp = aiJson.attack_direction === 'up';

  const defaultColors = {
    o_x: '#39FF14',
    o_y: '#FFA500',
    o_c: '#00F5FF',
    o_z: '#BD00FF',
    o_qb: '#FFD700'
  };
  const defaultSpeed = { o_c: 5, o_qb: 5 };

  const toXY = (nx, ny) => {
    const x = nx * fieldWidth;
    const yOffset = attackUp ? (losNorm - ny) * yardPerUnit : (ny - losNorm) * yardPerUnit;
    const y = losYard - yOffset;
    return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
  };

  // C1: shape 模板 — 从 AI 路线分类生成归一化坐标点
  const clampNorm = v => Math.min(Math.max(v, 0.02), 0.98);
  const generateRunPoints = (shape, px, py) => {
    const fwd = attackUp ? -1 : 1;
    const isLeft = px < 0.5;
    let pts;
    switch (shape) {
      case 'go':
        pts = [{ x: px, y: py }, { x: px, y: py + fwd * 0.35 }]; break;
      case 'out': {
        const side = isLeft ? -0.14 : 0.14;
        pts = [{ x: px, y: py }, { x: px, y: py + fwd * 0.18 }, { x: px + side, y: py + fwd * 0.30 }]; break;
      }
      case 'in': {
        const side = isLeft ? 0.12 : -0.12;
        pts = [{ x: px, y: py }, { x: px, y: py + fwd * 0.18 }, { x: px + side, y: py + fwd * 0.30 }]; break;
      }
      case 'curl':
        pts = [{ x: px, y: py }, { x: px, y: py + fwd * 0.25 }, { x: px + 0.005, y: py + fwd * 0.14 }]; break;
      case 'cross': {
        const end = isLeft ? Math.min(px + 0.40, 0.96) : Math.max(px - 0.40, 0.04);
        pts = [{ x: px, y: py }, { x: px, y: py + fwd * 0.12 }, { x: end, y: py + fwd * 0.28 }]; break;
      }
      case 'slant': {
        const dir = isLeft ? 0.12 : -0.12;
        pts = [{ x: px, y: py }, { x: px + dir, y: py + fwd * 0.20 }]; break;
      }
      case 'flat': {
        const dir = isLeft ? -0.15 : 0.15;
        pts = [{ x: px, y: py }, { x: px + dir, y: py + fwd * 0.04 }]; break;
      }
      case 'screen': {
        const dir = isLeft ? -0.10 : 0.10;
        pts = [{ x: px, y: py }, { x: px, y: py - fwd * 0.05 }, { x: px + dir, y: py - fwd * 0.03 }]; break;
      }
      default:
        console.warn(`[convertToSceneData] Unknown route shape: ${shape}, fallback to go`);
        pts = [{ x: px, y: py }, { x: px, y: py + fwd * 0.35 }]; break;
    }
    return pts.map(pt => ({ x: clampNorm(pt.x), y: clampNorm(pt.y) }));
  };

  // C1: 从顶层 routes 数组建立 player_id → shape 映射（AI 新输出格式）
  const routeShapeMap = {};
  (aiJson.routes || []).forEach(r => {
    if (r.player_id && r.shape) routeShapeMap[r.player_id] = r.shape;
  });

  // C2: 持球者明确指定为 QB（snap 后球立即到 QB 手中）
  const qbPlayer = (aiJson.players || []).find(p => p.id === 'o_qb');
  const ballHolderId = qbPlayer ? 'o_qb' : null;

  const players = (aiJson.players || []).map(p => {
    const { x, y } = toXY(p.x, p.y);

    // 优先使用新格式（routes 数组），兼容旧格式（p.route.points）
    // o_c（中锋）在 5v5 flag football 中不跑进攻路线，过滤 snap 线误判
    const shape = (p.id === 'o_c') ? null : routeShapeMap[p.id];
    let run = null;
    if (shape) {
      const rawPoints = generateRunPoints(shape, p.x, p.y);
      run = {
        type: 'run',
        points: rawPoints.map(pt => toXY(pt.x, pt.y)),
        endStyle: 'arrow',
        strokeWidth: 4
      };
    } else if (p.route && Array.isArray(p.route.points) && p.route.points.length > 0) {
      run = {
        type: 'run',
        points: p.route.points.map(pt => toXY(pt.x, pt.y)),
        endStyle: 'arrow',
        strokeWidth: 4
      };
    }

    return {
      id: p.id,
      label: p.name || p.label || { o_qb: 'Q', o_c: 'C', o_x: 'X', o_y: 'Y', o_z: 'Z' }[p.id] || p.id,
      x,
      y,
      color: defaultColors[p.id] || '#FFFFFF',
      speed: defaultSpeed[p.id] || 6,
      isCenter: p.id === 'o_c',
      routes: { motion: null, run }
    };
  });

  // C3: 从 routes 反推传球（取 confidence 最高的接球路线目标）
  const passes = [];
  if (aiJson.pass && aiJson.pass.points && aiJson.pass.points.length >= 2) {
    passes.push({
      type: 'pass',
      points: aiJson.pass.points.map(p => toXY(p.x, p.y)),
      startId: aiJson.pass.from || 'o_qb',
      endStyle: 'arrow',
      strokeWidth: 4
    });
  } else if (qbPlayer) {
    const receiverRoutes = (aiJson.routes || [])
      .filter(r => r.player_id !== 'o_qb' && r.player_id !== 'o_c' && r.shape !== 'screen')
      .sort((a, b) => (b.confidence || 0) - (a.confidence || 0));

    if (receiverRoutes.length > 0) {
      const topRoute = receiverRoutes[0];
      const target = (aiJson.players || []).find(p => p.id === topRoute.player_id);
      if (target) {
        const rawPts = generateRunPoints(topRoute.shape, target.x, target.y);
        const passEnd = rawPts[rawPts.length - 1];
        passes.push({
          type: 'pass',
          points: [toXY(qbPlayer.x, qbPlayer.y), toXY(passEnd.x, passEnd.y)],
          startId: 'o_qb',
          endStyle: 'arrow',
          strokeWidth: 4
        });
      }
    }
  }

  return {
    losYard,
    rushLineYard,
    ball: { holderId: ballHolderId, x: 0, y: 0 },
    passes,
    players
  };
};

// ─── 手绘图导入：后台处理 ─────────────────────────────────────────────────────

/**
 * 后台处理任务：下载图片 → 调 Tactic-Bridge → 轮询 → 解析 → 更新占位战术
 * @param {string} tacticId   - 占位战术 ID（已在 tactics 集合创建，status:'importing'）
 * @param {string} requestId  - 配额预占 requestId
 * @param {string} uid        - 用户 ID
 * @param {string} imagePath  - R2 相对路径
 * @param {string} tacticType - '5v5' | '11v11'
 */
const _processImportTask = async (tacticId, requestId, uid, imagePath, tacticType) => {
  // 0. 读取动态 AI 配置和 Prompt（都从 DB，带降级）
  const aiConfig = await _getAIConfig();
  const prompt = await _getImportPrompt();

  console.log(`[importTacticFromImage] Processing with AI model: ${aiConfig.model} (${aiConfig.tier} tier)`);
  console.log(`[importTacticFromImage] Prompt length: ${prompt.length} chars, token: ${aiConfig.token ? aiConfig.token.slice(0,8)+'...' : 'MISSING'}`);

  // 1. 下载 R2 图片 (lazy require — r2-adapter 在无 env vars 时加载即抛出)
  const { downloadFromR2 } = require('../utils/r2-adapter');
  const imageBuffer = await downloadFromR2(imagePath);
  if (!imageBuffer || imageBuffer.length === 0) {
    throw new Error(`Failed to download image from R2: ${imagePath} (buffer=${imageBuffer ? imageBuffer.length : 'null'})`);
  }
  console.log(`[importTacticFromImage] Image downloaded: ${imageBuffer.length} bytes`);

  // 2. 构建 multipart 请求发到 Tactic-Bridge
  const formData = new FormData();
  formData.append('file', imageBuffer, { filename: 'tactic.png', contentType: 'image/png' });
  formData.append('prompt', prompt);
  formData.append('model', aiConfig.model);
  formData.append('api', aiConfig.tier);

  const tbToken = aiConfig.token;
  if (!tbToken) throw new Error('TACTIC_BRIDGE_TOKEN not configured');
  const tbBaseUrl = 'https://www.endzonetactic.com/api/tactic-bridge';

  const submitRes = await axios.post(`${tbBaseUrl}?token=${tbToken}`, formData, {
    headers: formData.getHeaders ? formData.getHeaders() : {}
  });

  if (!submitRes.data || !submitRes.data.success) {
    throw new Error('Tactic-Bridge submit failed');
  }

  // 3. 处理同步 or 异步响应
  // 同步模式: data.text 直接包含 AI 结果（guide 文档记录的格式）
  // 异步模式: data.taskId → 需要轮询（保留作兼容）
  let aiResult = null;

  if (submitRes.data.data && submitRes.data.data.text !== undefined) {
    // 同步响应：直接从 text 字段读取结果
    console.log('[importTacticFromImage] Tactic-Bridge returned sync result');
    aiResult = { result: submitRes.data.data.text };
  } else {
    // 异步响应：轮询任务状态
    const tbTaskId = submitRes.data.data && submitRes.data.data.taskId;
    if (!tbTaskId) throw new Error('Tactic-Bridge: no text or taskId in response');

    const MAX_POLLS = 36;
    const POLL_INTERVAL_MS = 5000;

    for (let i = 0; i < MAX_POLLS; i++) {
      await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL_MS));
      const pollRes = await axios.get(`${tbBaseUrl}/${tbTaskId}?token=${tbToken}`);
      const pollData = pollRes.data && pollRes.data.data;
      if (!pollData) throw new Error('Tactic-Bridge poll returned empty data');

      if (pollData.status === 'completed') {
        aiResult = pollData;
        break;
      }
      if (pollData.status === 'failed') {
        throw new Error(`Tactic-Bridge task failed: ${pollData.error || 'unknown'}`);
      }
    }

    if (!aiResult) throw new Error('Tactic-Bridge task timed out after 180s');
  }

  // 4. 解析 AI JSON
  let rawText = aiResult.result || '';
  rawText = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim();
  const aiJson = JSON.parse(rawText);

  // 5. AJV 验证
  if (!validateAiOutput(aiJson)) {
    throw new Error('AI output failed schema validation');
  }

  // 6. 转换坐标
  const sceneData = convertToSceneData(aiJson, tacticType || '5v5');

  // 7. 更新占位战术（填入 sceneData，改状态为 ready）
  const updatePayload = { sceneData, status: 'ready', thumbnailUrl: '' };
  if (aiJson.tactic_name) updatePayload.title = aiJson.tactic_name;
  await TacticModel.update(tacticId, updatePayload);

  // 8. Confirm 配额
  const confirmResult = await permissionService.confirm(requestId, uid, { resourceId: tacticId });
  if (!confirmResult.success) {
    await permissionService.rollback(requestId, uid);
    throw new Error('Quota confirm failed after tactic import');
  }
};

// ─── 手绘图导入：公开接口 ─────────────────────────────────────────────────────

/**
 * 发起手绘图导入任务（立即在 tactics 集合创建占位战术，返回 tacticId）
 * event: { imagePath, title?, tacticType?, folderId?, uid (from JWT/context) }
 */
const importTacticFromImage = async (event) => {
  const wxContext = cloud.getWXContext();
  const uid = wxContext.UID || event.uid;

  try {
    if (!uid) return { success: false, errCode: ERR.USER_NOT_FOUND };

    const { imagePath, title = '手绘战术', tacticType = '5v5', folderId = null } = event;
    if (!imagePath) return { success: false, errCode: ERR.MISSING_PARAMS, errMsg: 'imagePath required' };

    // 1. 配额预占
    const requestId = generateRequestId(uid, 'tactic.import');
    const reserveResult = await permissionService.reserve(uid, 'FEAT_TACTIC', 1, {
      requestId,
      resourceType: 'TACTIC'
    });
    if (!reserveResult.allowed) return reserveResult.toErrorResponse();

    // 2. 创建占位战术（status: 'importing'，sceneData: null）
    const { id: tacticId } = await TacticModel.create({
      uid,
      userId: uid,
      title,
      type: tacticType,
      linkId: null,
      sceneData: null,
      status: 'importing',
      imagePath,
      previewColor: '#00F5FF',
      thumbnailUrl: '',
      folderId,
      allowCopy: false
    });
    if (folderId) await TacticModel.updateFolderLink(tacticId, null, folderId);

    // 3. 异步后台处理 (fire-and-forget)
    _processImportTask(tacticId, requestId, uid, imagePath, tacticType).catch(async (err) => {
      // 提取 Tactic-Bridge 完整错误体（比 err.message 更有诊断价值）
      const tbErrBody = err.response?.data;
      const errMsg = tbErrBody
        ? `[TB ${err.response.status}] ${JSON.stringify(tbErrBody).slice(0, 400)}`
        : err.message;
      console.error('[importTacticFromImage] task error:', errMsg);
      // 无论 update 是否失败，rollback 必须执行（配额释放优先级更高）
      const updatePromise = TacticModel.update(tacticId, { status: 'error', errMsg })
        .catch(updateErr => console.error('[importTacticFromImage] update error:', updateErr.message));
      const rollbackPromise = permissionService.rollback(requestId, uid)
        .catch(rollbackErr => console.error('[importTacticFromImage] rollback error:', rollbackErr.message));
      await Promise.all([updatePromise, rollbackPromise]);
    });

    return { success: true, tacticId };
  } catch (e) {
    return { success: false, errMsg: e.message };
  }
};

/**
 * 查询导入状态（直接读 tactics 集合，无需中间表）
 * event: { tacticId, uid }
 */
const importTacticStatus = async (event) => {
  const wxContext = cloud.getWXContext();
  const uid = wxContext.UID || event.uid;
  const { tacticId } = event;

  try {
    if (!tacticId) return { success: false, errCode: ERR.MISSING_PARAMS, errMsg: 'tacticId required' };

    const tactic = await TacticModel.getById(tacticId);
    if (!tactic || tactic.uid !== uid) return { success: false, errCode: ERR.NOT_FOUND };

    return {
      success: true,
      status: tactic.status,        // 'importing' | 'ready' | 'error'
      tacticId,
      errMsg: tactic.errMsg || null
    };
  } catch (e) {
    return { success: false, errMsg: e.message };
  }
};

module.exports = { saveTactic, getTactics, getTacticDetail, deleteTactic, moveTactic, duplicateTactic, getShareLink, checkQuota, getSharePreview, importTacticFromImage, importTacticStatus, convertToSceneData };
