/**
 * File Name: helpers.js
 * File Path: cloudfunctions/endzoneFunctions/utils/helpers.js
 * Version: v 1.7.0
 * Version Notes:
 * 1. [Refactor] 新增 getUid 方法，支持基于 UID 的身份识别。
 * 2. [Optimization] getSafeUserUid 增加请求级别缓存。
 * 3. [Refactor] 用 SimpleCache 替换手写的 _levelConfigCache 和 _uidMapCache。
 */
const { cloud, db, _ } = require('./db');
const crypto = require('crypto');
const SimpleCache = require('./cache');

const ACCOUNT_LEVELS = ['BASIC', 'TRIAL', 'TEAM', 'CLUB'];

const LEVEL_RANK = {
  BASIC: 0,
  TRIAL: 1,
  TEAM: 2,
  CLUB: 3
};

const LEGACY_LEVEL_MAP = {
  PRO: 'TEAM',
  ELITE: 'CLUB'
};

const isKnownLevel = (level) => {
  return ACCOUNT_LEVELS.includes(level) || Object.prototype.hasOwnProperty.call(LEGACY_LEVEL_MAP, level);
};

const _levelConfigCache = new SimpleCache(1000 * 60 * 5); // 5 min TTL
const _uidCache = new SimpleCache(1000 * 10);             // 10 sec TTL

const getOpenId = () => {
  const wxContext = cloud.getWXContext();
  return wxContext.OPENID;
};

const getUid = () => {
  const wxContext = cloud.getWXContext();
  return wxContext.UID;
};

const generateUID = () => {
  return 'u_' + Date.now().toString(36) + Math.random().toString(36).substr(2, 5);
};

/**
 * Generate a random alphanumeric code.
 * @param {number} length - Code length (default 4)
 * @param {Object} options
 * @param {boolean} options.uppercase - Use uppercase (default false)
 * @param {boolean} options.excludeAmbiguous - Exclude O/0/I/1/l (default false)
 */
const generateCode = (length = 4, options = {}) => {
  let chars = options.uppercase
    ? 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
    : 'abcdefghijklmnopqrstuvwxyz0123456789';
  if (options.excludeAmbiguous) {
    chars = options.uppercase
      ? 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
      : 'abcdefghjkmnpqrstuvwxyz23456789';
  }
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
};

const generateReferralCode = () => generateCode(4);

const generateRequestId = (uid, action) => {
  const safeUid = uid || 'unknown';
  const safeAction = action || 'unknown';
  // 生成4个加密安全的base-36字符
  const randomBytes = crypto.randomBytes(2); // 2字节 = 16位 (0-65535)
  const randomNum = randomBytes.readUIntBE(0, 2); // 0-65535
  const base36 = randomNum.toString(36).padStart(4, '0').slice(-4); // 确保4个字符
  return `${safeUid}:${safeAction}:${Date.now()}:${base36}`;
};

const normalizeLevel = (level, endDate = null) => {
  if (!level) return 'BASIC';

  const mapped = LEGACY_LEVEL_MAP[level] || level;
  if (!Object.prototype.hasOwnProperty.call(LEVEL_RANK, mapped)) return 'BASIC';

  if (mapped !== 'BASIC' && endDate) {
    const utc8Today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
    if (String(endDate) < utc8Today) return 'BASIC';
  }

  return mapped;
};

const buildQuotaKey = (featureId, featureConfig) => {
  if (!featureConfig || !featureConfig.period) return featureId;

  const now = new Date(Date.now() + 8 * 3600 * 1000);
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');

  if (featureConfig.period === 'monthly') {
    return `${featureId}_${year}_${month}`;
  }

  if (featureConfig.period === 'daily') {
    const day = String(now.getUTCDate()).padStart(2, '0');
    return `${featureId}_${year}_${month}_${day}`;
  }

  return featureId;
};

const getSafeUserUid = async (openId) => {
  // 验证 openId
  if (!openId || typeof openId !== 'string') throw new Error('Invalid OpenID provided');
  const cleanOpenId = openId.trim();
  if (cleanOpenId.length === 0) throw new Error('Empty OpenID provided');

  const cached = _uidCache.peek(cleanOpenId);
  if (cached !== undefined) return cached;

  try {
    // [Fix] 拆分 OR 查询，避免 _openid 与 嵌套字段 组合使用时可能触发的 SDK 序列化 Bug
    let userQuery = await db.collection('users').where({ _openid: cleanOpenId }).get();

    if (userQuery.data.length === 0) {
      userQuery = await db.collection('users').where({ 'identities.weixin': cleanOpenId }).get();
    }

    if (userQuery.data.length > 0) {
      const uid = userQuery.data[0].uid;
      _uidCache.set(cleanOpenId, uid);
      return uid;
    }
    console.warn('[getSafeUserUid] No user found for OpenID:', cleanOpenId);
    return null;
  } catch (e) {
    console.error('[getSafeUserUid] Error:', e);
    throw e;
  }
};

/**
 * [New] 检查用户账户是否在有效期内
 * @param {Object} user 用户文档对象
 * @returns {Boolean} true 表示有效，false 表示已过期
 */
const isAccountActive = (user) => {
    if (!user) return false;
    if (!isKnownLevel(user.account_level)) return false;
    const level = normalizeLevel(user.account_level);
    if (level === 'BASIC') return true; // BASIC 永不过期
    
    if (!user.end_date) return false; // 非 BASIC 必须有 end_date
    
    // 使用UTC+8时区进行日期比较（与normalizeLevel保持一致）
    const utc8Today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
    const endDateStr = String(user.end_date);
    // 验证格式为YYYY-MM-DD
    if (!/^\d{4}-\d{2}-\d{2}$/.test(endDateStr)) return false;
    return endDateStr >= utc8Today;
};


/**
 * [New] 统一团队权限检查
 * @param {string} teamId - 球队ID
 * @param {string} uid - 用户UID
 * @param {Array} allowedRoles - 允许的角色列表 (默认管理层: COMMANDER, COACH)
 */
const checkTeamRole = async (teamId, uid, allowedRoles = ['COMMANDER', 'COACH']) => {
    if (!teamId || !uid) return false;
    const res = await db.collection('team_members').where({
        teamId,
        uid,
        role: _.in(allowedRoles)
    }).count();
    return res.total > 0;
};

const getLevelConfig = async () => {
    return _levelConfigCache.get('config', async () => {
        // feature_registry is the single source of truth for all quota/rule definitions
        const res = await db.collection('system_configs').doc('feature_registry').get();
        if (!res.data || !res.data.features) {
            throw new Error('SYSTEM_CONFIG_MISSING: feature_registry missing or malformed');
        }

        const features = res.data.features;
        const rights = {};

        // Map Registry back to Rights format for legacy compatibility
        // Note: If TRIAL is missing/invalid, use BASIC as fallback to ensure minimum viable quota
        const getLevelValue = (featureName, level, fallbackLevel = 'BASIC') => {
            const value = features[featureName]?.levels?.[level];
            if (value !== undefined && value !== null && value !== '') return value;
            return features[featureName]?.levels?.[fallbackLevel] ?? 0;
        };

        ACCOUNT_LEVELS.forEach(lvl => {
            rights[lvl] = {
                maxTactics: getLevelValue('FEAT_TACTIC', lvl),
                maxTeams: getLevelValue('FEAT_TEAM_OFFICIAL', lvl),
                maxTempTeams: getLevelValue('FEAT_TEAM_TEMP', lvl),
                aiMonthlyPoints: getLevelValue('FEAT_AI_MONTHLY', lvl)
            };
        });

        return {
            rights,
            team_rules: res.data.team_rules,
            subscription_durations: res.data.subscription_durations,
            metadata: res.data.metadata
        };
    });
};

/**
 * Safe error response — logs full error server-side, returns generic to client.
 * @param {string} context - Function name for logging
 * @param {Error} error - The caught error
 * @param {string} [errCode] - Optional error code from error-codes.js
 * @returns {Object} Safe response object
 */
const safeError = (context, error, errCode = 'SYSTEM_ERROR') => {
  console.error(`[${context}]`, error.message, error.stack);
  return { success: false, errCode, errMsg: 'An internal error occurred.' };
};

/**
 * Escape special characters for RegExp
 * @param {string} str 
 */
const escapeRegex = (str) => {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
};

module.exports = {
  getOpenId,
  getUid,
  getSafeUserUid,
  generateUID,
  generateCode, 
  generateReferralCode,
  getLevelConfig,
  checkTeamRole,
  isAccountActive,
  safeError,
  escapeRegex,
  ACCOUNT_LEVELS,
  LEVEL_RANK,
  LEGACY_LEVEL_MAP,
  normalizeLevel,
  buildQuotaKey,
  generateRequestId,
  isKnownLevel
};
