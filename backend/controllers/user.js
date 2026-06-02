/**
 * File Name: user.js
 * File Path: cloudfunctions/endzoneFunctions/controllers/user.js
 * Version: v 3.0.0
 * Version Notes:
 * 1. [Identity] 实施手机号强制绑定方案。
 * 2. [Migration] 支持通过手机号找回账户，实现跨设备 UID 持久化。
 * 3. [Security] 移除手动更新手机号接口，仅允许微信授权获取。
 */
const { cloud, db, _ } = require('../utils/db');
const { getOpenId, getUid, getSafeUserUid, generateUID, generateReferralCode, getLevelConfig, safeError, normalizeLevel } = require('../utils/helpers');
const { convertCloudUrls } = require('../utils/url-helper');
const { syncFileToR2, syncFileToR2Now } = require('../utils/sync-helper');
const { getPhoneNumber } = require('../utils/wechat-api');
const { getUserSubscription } = require('../modules/subscription/services/SubscriptionService');
const maintenanceCtrl = require('./team/maintenance');
const ERR = require('../utils/error-codes');

// --- Constants ---
const EXPIRABLE_LEVELS = ['TRIAL', 'TEAM', 'CLUB'];

/**
 * 内部辅助：检查并降级过期订阅（TRIAL / TEAM / CLUB → BASIC）
 * 含竞态保护：降级前查 sub_subscriptions，防止覆盖刚完成的支付
 */
async function _checkAndDowngradeExpired(userId, user) {
  if (!EXPIRABLE_LEVELS.includes(user.account_level)) return null;
  if (!user.end_date) return null;

  const utc8Today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  if (String(user.end_date) > utc8Today) return null;

  if (user.uid) {
    try {
      const activeSub = await getUserSubscription(user.uid);
      if (activeSub && activeSub.endDate) {
        const activeEndStr = new Date(activeSub.endDate).toISOString().slice(0, 10);
        if (activeEndStr > utc8Today) {
          console.log(`[loginUser] sub_subscriptions 有有效记录，跳过降级 uid=${user.uid}`);
          return null;
        }
      }
    } catch (subErr) {
      console.warn('[loginUser] sub_subscriptions 检查失败，保守跳过降级:', subErr.message);
      return null;
    }
  }

  await db.collection('users').doc(String(userId)).update({
    data: {
      account_level: 'BASIC',
      end_date: null,
      updateTime: db.serverDate()
    }
  });
  console.log(`[loginUser] 订阅到期自动降级 uid=${user.uid} level=${user.account_level} end_date=${user.end_date} → BASIC`);
  return { account_level: 'BASIC', end_date: null };
}

// Helper: Build Base User Query (Supports UID and legacy OpenID)
function _buildUserQuery(uid, openid) {
  const conds = [];
  if (uid) conds.push({ uid: uid });
  if (openid) {
    conds.push({ _openid: openid });
    conds.push({ 'identities.weixin': openid });
  }
  if (conds.length === 0) return { _id: '__non_existent__' };
  return _.or(conds);
}

/**
 * [Migration] 通过 phoneNumber 查找已有用户
 * 用于 openid 变更但电话相同时的账户关联
 */
async function _findUserByPhone(phoneNumber) {
    if (!phoneNumber) return null;
    // 检查主 phoneNumber 字段或 identities.phone 字段
    const res = await db.collection('users').where(_.or([
        { phoneNumber: phoneNumber },
        { 'identities.phone': phoneNumber }
    ])).get();
    return res.data.length > 0 ? res.data[0] : null;
}

// Helper: generate a random username for new users
const generateRandomUsername = () => 'user_' + Math.random().toString(36).substr(2, 6);

// [Security] Whitelist of allowed profile fields
const ALLOWED_PROFILE_FIELDS = [
  'nickName', 'avatarUrl', 'avatarUrl_origin', 'gender',
  'country', 'province', 'city', 'language', 'email', 'role'
];

const RESERVED_NICKNAMES = ['COMMANDER', 'NONAME'];

/**
 * [Identity] Check if a nickname is reserved
 */
function isNicknameReserved(nickName) {
    if (!nickName || typeof nickName !== 'string') return false;
    return RESERVED_NICKNAMES.includes(nickName.trim().toUpperCase());
}

/**
 * 内部工具：生成并绑定新邀请码 (Schema v2)
 */
const rotateUserInviteCode = async (uid) => {
    let newCodeStr;
    let isUnique = false;
    let attempts = 0;

    while (!isUnique && attempts < 10) {
        newCodeStr = generateReferralCode();
        const check = await db.collection('referral_codes').where({ referral_code: newCodeStr }).count();
        if (check.total === 0) isUnique = true;
        attempts++;
    }

    if (!isUnique) {
        console.error('[Rotate] Failed to generate unique code for', uid);
        return null;
    }

    const addRes = await db.collection('referral_codes').add({
        data: {
            referral_code: newCodeStr,
            uid: uid,
            createTime: db.serverDate()
        }
    });

    await db.collection('users').where({ uid }).update({
        data: { referralCodeId: addRes._id }
    });

    return newCodeStr;
};

/**
 * 检查并执行用户升级
 */
const checkAndUpgradeUser = async (uid) => {
    try {
        const [userRes, config] = await Promise.all([
            db.collection('users').where({ uid }).get(),
            getLevelConfig()
        ]);

        if (userRes.data.length === 0) return;
        const user = userRes.data[0];

        const currentLevel = normalizeLevel(user.account_level || 'BASIC');
        const invites = user.stats?.invitationCount || 0;

        let newLevel = currentLevel;
        const rules = config.upgrade;
        if (!rules) return;

        if (currentLevel === 'BASIC' && invites >= rules.TO_PRO.inviteReq) {
            newLevel = 'TEAM';
        }
        if ((currentLevel === 'BASIC' || currentLevel === 'TEAM') && invites >= rules.TO_ELITE.inviteReq) {
            newLevel = 'CLUB';
        }

        if (newLevel !== currentLevel) {
            const now = new Date();
            const startStr = now.toISOString().slice(0, 10);
            const durationDays = config.subscription_durations[newLevel];

            const endDate = new Date(now.getTime() + durationDays * 24 * 3600 * 1000);
            const endStr = endDate.toISOString().slice(0, 10);

            await db.collection('users').doc(user._id).update({
                data: {
                    account_level: newLevel,
                    start_date: startStr,
                    end_date: endStr
                }
            });
            console.log(`[Level] User ${uid} upgraded to ${newLevel}`);
        }
    } catch (e) {
        console.error('[Level] Upgrade Check Failed:', e);
    }
};

const loginUser = async (event) => {
  console.log('[loginUser] Event:', JSON.stringify(event));
  const { userInfo, inviteCode } = event;
  const wxContext = cloud.getWXContext() || {};
  const openId = wxContext.OPENID;
  const uidFromContext = wxContext.UID;
  
  console.log('[loginUser] OpenID:', openId, 'UID:', uidFromContext);

  try {
    if (!openId) return { success: false, errMsg: 'No OpenID' };

    // 1. 尝试直接匹配用户
    const userRes = await db.collection('users').where(_buildUserQuery(uidFromContext, openId)).get();

    let finalUser = null;
    let isMigrated = false;

    if (userRes.data.length > 0) {
      // --- A. 老用户直接命中 ---
      finalUser = userRes.data[0];
    } else {
      // --- B. OpenID 未命中，尝试手机号回退匹配 (针对换设备用户) ---
      const phoneToMatch = userInfo?.phoneNumber;
      if (phoneToMatch) {
          const existingByPhone = await _findUserByPhone(phoneToMatch);
          if (existingByPhone) {
              console.log('[loginUser] Phone matched existing user, rebinding openid:', existingByPhone.uid);
              
              const updatePayload = {
                  _openid: openId,
                  'identities.weixin': openId,
                  lastLogin: db.serverDate(),
                  'stats.loginCount': _.inc(1)
              };
              await db.collection('users').doc(existingByPhone._id).update({ data: updatePayload });
              
              // [Perf] Avoid extra .get() — merge update fields in-memory
              finalUser = {
                ...existingByPhone,
                _openid: openId,
                lastLogin: new Date(),
                stats: { ...(existingByPhone.stats || {}), loginCount: ((existingByPhone.stats?.loginCount) || 0) + 1 }
              };
              isMigrated = true;
          }
      }
    }

    if (finalUser) {
      // --- 处理登录更新 ---
      const updatePayload = { 
        lastLogin: db.serverDate(), 
        'stats.loginCount': _.inc(1),
        ...( !finalUser.uid && { uid: uidFromContext || generateUID() } )
      };

      if (!finalUser.referralCodeId) {
          await rotateUserInviteCode(finalUser.uid || uidFromContext);
      }

      await db.collection('users').doc(finalUser._id).update({ data: updatePayload });

      maintenanceCtrl.checkUserTeams(finalUser.uid || uidFromContext).catch(() => {});

      if (!finalUser.hasSeededLibrary) {
        const seedUid = finalUser.uid || uidFromContext;
        console.log('[loginUser.seed] existing-user check uid=%s userDocId=%s hasSeededLibrary=false → dispatching seed',
          seedUid, finalUser._id);
        const { ensureLibrarySeeded } = require('../services/librarySeed');
        // NOTE: rootFolderId not looked up here (fire-and-forget path).
        // librarySeed will log SKIP reason=missing_rootFolderId; if logs show this,
        // add a folders collection lookup here: where({ userId, parentId: null }).
        ensureLibrarySeeded({
          uid: seedUid, openId,
          rootFolderId: null, userDocId: finalUser._id
        }).then(r => {
          console.log('[loginUser.seed] existing-user result uid=%s r=%j', seedUid, r);
        }).catch(e => console.warn('[loginUser.seed] existing-user seed threw: %s', e.message));
      } else {
        console.log('[loginUser.seed] existing-user uid=%s hasSeededLibrary=true → no-op',
          finalUser.uid || uidFromContext);
      }

      const rawAvatar = finalUser.profile?.avatarUrl;
      if (rawAvatar && !rawAvatar.startsWith('http')) {
          // [Fix] 增加 autoCleanup: true，确保同步后删除 TCB 原始文件，防止残留
          syncFileToR2(rawAvatar, undefined, { autoCleanup: true }).catch(err => {
              console.warn('[loginUser] Avatar background sync failed:', err.message);
          });
      }

      // [Perf] Avoid extra .get() after update() — merge known update fields in-memory
      const latestUser = {
        ...finalUser,
        lastLogin: new Date(),
        stats: { ...(finalUser.stats || {}), loginCount: ((finalUser.stats?.loginCount) || 0) + 1 },
        ...( !finalUser.uid && { uid: uidFromContext || generateUID() } )
      };

      let userForProcess = latestUser;
      try {
        const downgradeFields = await _checkAndDowngradeExpired(finalUser._id, latestUser);
        if (downgradeFields) {
          userForProcess = { ...latestUser, ...downgradeFields };
        }
      } catch (downgradeErr) {
        console.error('[loginUser] _checkAndDowngradeExpired threw:', downgradeErr.message);
      }

      const [processedUser] = await convertCloudUrls(cloud, [userForProcess], 'profile.avatarUrl');
      return { success: true, user: processedUser, isMigrated };

     } else {
       // --- C. 新用户 → 自动注册（邀请码可选，有效时记录 referral）---
       console.log('[loginUser] New user, auto-registering...');

       const newUid = uidFromContext || generateUID();
       const phoneForReg = userInfo?.phoneNumber || null;

       // [Optional] 邀请码处理：有且有效则记录，无则跳过
       let inviterUid = null;
       let codeDocId = null;
       if (inviteCode) {
         const targetStr = inviteCode.toLowerCase().trim();
         const codeQuery = await db.collection('referral_codes').where({ referral_code: targetStr }).get();
         if (codeQuery.data.length > 0) {
           inviterUid = codeQuery.data[0].uid;
           codeDocId = codeQuery.data[0]._id;
         }
       }

       // Determine username: use client-provided if valid, else generate random
       let resolvedUsername = generateRandomUsername();
       if (userInfo && typeof userInfo.username === 'string' && userInfo.username.trim()) {
         const uname = userInfo.username.trim().toLowerCase();
         if (uname.length < 6) {
           return { success: false, errCode: ERR.USERNAME_TOO_SHORT, errMsg: 'Username must be at least 6 characters' };
         }
         if (!/^[a-z0-9_@#$.\-]+$/.test(uname)) {
           return { success: false, errCode: ERR.USERNAME_INVALID_FORMAT, errMsg: 'Invalid username format' };
         }
         const existingByUsername = await db.collection('users').where({ username: uname }).limit(1).get();
         if (existingByUsername.data && existingByUsername.data.length > 0) {
           return { success: false, errCode: ERR.USERNAME_TAKEN, errMsg: 'Username already taken' };
         }
         resolvedUsername = uname;
       }

       if (userInfo?.nickName && isNicknameReserved(userInfo.nickName)) {
         return { success: false, errCode: ERR.NICKNAME_RESERVED, errMsg: 'Reserved nickname' };
       }

       const newUser = {
         _openid: openId,
         uid: newUid,
         identities: {
           weixin: openId,
           ...(phoneForReg && { phone: phoneForReg })
         },
         ...(phoneForReg && { phoneNumber: phoneForReg }),
         username: resolvedUsername,
         profile: {
           nickName: userInfo?.nickName || 'NONAME',
           avatarUrl: userInfo?.avatarUrl || '',
           level: 1,
           ...(phoneForReg && { phoneNumber: phoneForReg })
         },
         account_level: 'BASIC',
         has_used_trial: false,
         start_date: new Date().toISOString().slice(0, 10),
         settings: { theme: 'dark' },
         stats: { loginCount: 1, totalDuration: 0, tacticOpenCount: 0, invitationCount: 0 },
         hasSeededLibrary: false,
         ...(inviterUid && { referredBy: inviterUid }),
         createdAt: db.serverDate(), lastLogin: db.serverDate()
       };

       const res = await db.collection('users').add({ data: newUser });

       const rootFolderRes = await db.collection('folders').add({
         data: {
           uid: newUid,
           _openid: openId,
           userId: newUid,
           name: 'Root',
           parentId: null,
           folders: [],
           tactics: [],
           createTime: db.serverDate()
         }
       });
       const rootFolderId = rootFolderRes._id;

       if (inviterUid && codeDocId) {
         await db.collection('users').where({ uid: inviterUid }).update({
           data: { 'stats.invitationCount': _.inc(1) }
         });
         await checkAndUpgradeUser(inviterUid).catch(() => {});
         await db.collection('referral_codes').doc(codeDocId).remove();
         await rotateUserInviteCode(inviterUid);
       }

       await rotateUserInviteCode(newUid);

       try {
         console.log('[loginUser.seed] new-user dispatching uid=%s rootFolderId=%s userDocId=%s',
           newUid, rootFolderId, res._id);
         const { ensureLibrarySeeded } = require('../services/librarySeed');
         const seedResult = await ensureLibrarySeeded({ uid: newUid, openId, rootFolderId, userDocId: res._id });
         console.log('[loginUser.seed] new-user result uid=%s r=%j', newUid, seedResult);
       } catch (seedErr) {
         console.warn('[loginUser.seed] new-user threw (non-fatal): %s', seedErr.message);
       }

       if (newUser.profile.avatarUrl && !newUser.profile.avatarUrl.startsWith('http')) {
         syncFileToR2(newUser.profile.avatarUrl, undefined, { autoCleanup: true }).catch(() => {});
       }

       const userObj = { ...newUser, _id: res._id };
       const [processedUser] = await convertCloudUrls(cloud, [userObj], 'profile.avatarUrl');

       return { success: true, user: processedUser, isNew: true };
     }
  } catch (e) {
    return safeError('loginUser', e);
  }
};

const autoRegister = async (event) => {
  console.log('[autoRegister] Starting auto registration');
  const wxContext = cloud.getWXContext() || {};
  const openId = wxContext.OPENID;
  const uidFromContext = wxContext.UID;

  try {
    if (!openId) return { success: false, errMsg: 'No OpenID' };

    const userRes = await db.collection('users').where(_buildUserQuery(uidFromContext, openId)).get();
    if (userRes.data.length > 0) {
      const existingUser = userRes.data[0];
      const [processedUser] = await convertCloudUrls(cloud, [existingUser], 'profile.avatarUrl');
      return { success: true, user: processedUser, isExisting: true };
    }

    const newUid = uidFromContext || generateUID();
    const newUser = {
      _openid: openId,
      uid: newUid,
      identities: { weixin: openId },
      username: generateRandomUsername(),
      profile: {
        nickName: 'NONAME',
        avatarUrl: '',
        level: 1
      },
      account_level: 'BASIC',
      has_used_trial: false,
      start_date: new Date().toISOString().slice(0, 10),
      settings: { theme: 'dark' },
      stats: { loginCount: 1, totalDuration: 0, tacticOpenCount: 0, invitationCount: 0 },
      hasSeededLibrary: false,
      createdAt: db.serverDate(),
      lastLogin: db.serverDate()
    };

    const res = await db.collection('users').add({ data: newUser });

    const rootFolderResAR = await db.collection('folders').add({
      data: {
        uid: newUid,
        _openid: openId,
        userId: newUid,
        name: 'Root',
        parentId: null,
        folders: [],
        tactics: [],
        createTime: db.serverDate()
      }
    });
    const rootFolderIdAR = rootFolderResAR._id;

    await rotateUserInviteCode(newUid);

    try {
      console.log('[autoRegister.seed] dispatching uid=%s rootFolderId=%s userDocId=%s',
        newUid, rootFolderIdAR, res._id);
      const { ensureLibrarySeeded } = require('../services/librarySeed');
      const seedResult = await ensureLibrarySeeded({ uid: newUid, openId, rootFolderId: rootFolderIdAR, userDocId: res._id });
      console.log('[autoRegister.seed] result uid=%s r=%j', newUid, seedResult);
    } catch (seedErr) {
      console.warn('[autoRegister.seed] threw (non-fatal): %s', seedErr.message);
    }

    const userObj = { ...newUser, _id: res._id };
    const [processedUser] = await convertCloudUrls(cloud, [userObj], 'profile.avatarUrl');

    console.log('[autoRegister] New user registered:', newUid);
    return { success: true, user: processedUser, isNew: true };
  } catch (e) {
    return safeError('autoRegister', e);
  }
};

/**
 * 获取推荐码接口 (Schema v2)
 */
const getReferralCode = async (event) => {
    const wxContext = cloud.getWXContext();
    const uid = wxContext.UID;
    try {
        if (!uid) return { success: false, errCode: ERR.USER_NOT_FOUND };

        const userRes = await db.collection('users').where({ uid }).field({ referralCodeId: true, stats: true }).get();
        if (userRes.data.length === 0) return { success: false };

        const user = userRes.data[0];
        const refId = user.referralCodeId;

        if (!refId) {
            const newCode = await rotateUserInviteCode(uid);
            return { success: true, referralCode: newCode, invitationCount: user.stats?.invitationCount || 0 };
        }

        const codeRes = await db.collection('referral_codes').doc(refId).get().catch(() => ({ data: null }));

        if (!codeRes.data) {
            const newCode = await rotateUserInviteCode(uid);
            return { success: true, referralCode: newCode, invitationCount: user.stats?.invitationCount || 0 };
        }

        return {
            success: true,
            referralCode: codeRes.data.referral_code,
            invitationCount: user.stats?.invitationCount || 0
        };

    } catch (e) { return safeError('getReferralCode', e); }
};

const updateReferralCode = async (event) => {
    const wxContext = cloud.getWXContext();
    const uid = wxContext.UID;
    try {
        if (!uid) return { success: false, errCode: ERR.USER_NOT_FOUND };

        const userRes = await db.collection('users').where({ uid }).get();
        const oldRefId = userRes.data[0]?.referralCodeId;
        if (oldRefId) {
            await db.collection('referral_codes').doc(oldRefId).remove().catch(() => {});
        }

        const newCode = await rotateUserInviteCode(uid);
        return { success: true, referralCode: newCode };
    } catch(e) { return safeError('updateReferralCode', e); }
};

const updateUserProfile = async (event) => {
  const { userInfo } = event;
  const wxContext = cloud.getWXContext();
  const uid = wxContext.UID;
  try {
    if (!uid) return { success: false, errCode: ERR.USER_NOT_FOUND };
    const userQuery = await db.collection('users').where({ uid }).get();
    if (userQuery.data.length === 0) return { success: false, errCode: ERR.USER_NOT_FOUND };
    
    const user = userQuery.data[0];
    const docId = user._id;
    const updateData = { updateTime: db.serverDate() };

    if (typeof userInfo.username === 'string') {
      const u = userInfo.username.trim().toLowerCase();
      if (u.length < 6) {
        return { success: false, errCode: ERR.USERNAME_TOO_SHORT, errMsg: 'Username must be at least 6 characters' };
      }
      if (!/^[a-z0-9_@#$.\-]+$/.test(u)) {
        return { success: false, errCode: ERR.USERNAME_INVALID_FORMAT, errMsg: 'Invalid username format' };
      }
      const existingUser = await db.collection('users')
        .where({ username: u, uid: _.neq(uid) })
        .limit(1)
        .get();

      if (existingUser.data.length > 0) {
        return { success: false, errCode: ERR.USERNAME_TAKEN, errMsg: 'This username is already taken' };
      }
      updateData['username'] = u;
    }
    
    if (userInfo.email) updateData['email'] = String(userInfo.email).trim();

    if (userInfo.nickName && isNicknameReserved(userInfo.nickName)) {
      return { success: false, errCode: ERR.NICKNAME_RESERVED, errMsg: 'Reserved nickname' };
    }
    
    let resolvedPhoneNumber = null;

    // [Identity] 禁止手动更新手机号，仅支持通过 phoneCode 更新
    if (userInfo.phoneCode) {
        const phoneRes = await getPhoneNumber(userInfo.phoneCode);
        if (phoneRes.success) {
            const cleanPhone = phoneRes.phoneNumber;
            
            // [New] 唯一性检查：防止一个手机号绑定多个账户
            const phoneExists = await db.collection('users')
                .where({ phoneNumber: cleanPhone, uid: _.neq(uid) })
                .count();
            if (phoneExists.total > 0) {
                return { success: false, errCode: 'PHONE_TAKEN', errMsg: '该手机号已被其他用户绑定' };
            }
            
            updateData['phoneNumber'] = cleanPhone;
            updateData['identities.phone'] = cleanPhone;
            updateData['profile.phoneNumber'] = cleanPhone;
            resolvedPhoneNumber = cleanPhone;
        } else {
            return { success: false, errMsg: '微信手机号授权失败' };
        }
    }

    const profileToWrite = { ...userInfo };
    const newAvatar = profileToWrite.avatarUrl;
    if (newAvatar && typeof newAvatar === 'string' && !newAvatar.startsWith('http')) {
        try {
            await syncFileToR2Now(newAvatar, undefined, { strictCleanup: false });
        } catch (e) {
            return { success: false, errCode: ERR.SYSTEM_ERROR, errMsg: 'Avatar sync failed' };
        }
    }

    Object.keys(profileToWrite).forEach(key => {
      if (ALLOWED_PROFILE_FIELDS.includes(key)) {
        updateData[`profile.${key}`] = profileToWrite[key];
      }
    });

    await db.collection('users').doc(docId).update({ data: updateData });

    // 如果本次更新包含了手机号，返回给前端以便同步本地 UI 状态
    if (resolvedPhoneNumber) {
        return { success: true, phoneNumber: resolvedPhoneNumber };
    }
    return { success: true };
  } catch (e) { return safeError('updateUserProfile', e); }
};

const searchUser = async (event) => {
    const { query } = event;
    if (!query) return { success: true, users: [] };

    const trimmedQuery = String(query).trim();
    if (trimmedQuery.length === 0) return { success: true, users: [] };
    
    const escapedQuery = trimmedQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    try {
        const fuzzy = db.RegExp({ regexp: escapedQuery, options: 'i' });
        const res = await db.collection('users')
            .where(_.or([ { 'profile.nickName': fuzzy }, { username: fuzzy } ]))
            .limit(20)
            .field({ uid: true, username: true, 'profile.nickName': true, 'profile.avatarUrl': true })
            .get();

        const users = await convertCloudUrls(cloud, res.data, 'profile.avatarUrl');
        return { success: true, users: users };
    } catch (e) { return safeError('searchUser', e); }
};

const getUserStats = async (event) => {
    const wxContext = cloud.getWXContext();
    const uid = wxContext.UID;
    try {
        if (!uid) return { success: false, errCode: ERR.USER_NOT_FOUND };

        const [gamesRes, tacticsRes, userRes, trainingRes] = await Promise.all([
            db.collection('team_game_player_stats').where({
                uid: uid,
                hasPlayed: _.or([_.eq(true), _.exists(false)])
            }).count(),
            db.collection('tactics').where({ userId: uid }).count(),
            db.collection('users').where({ uid }).field({ stats: true }).get(),
            db.collection('team_training_attendance').where({ uid: uid, status: 'PRESENT' }).count()
        ]);

        return {
            success: true,
            stats: {
                gamesPlayed: gamesRes.total,
                tacticCount: tacticsRes.total,
                invitationCount: userRes.data[0]?.stats?.invitationCount || 0,
                trainingCount: trainingRes.total
            }
        };
    } catch (e) { return safeError('getUserStats', e); }
};

const getTrialStatus = async (event) => {
  const wxContext = cloud.getWXContext();
  const uid = wxContext.UID;
  if (!uid) return { success: false, errCode: 'NO_UID' };
  try {
    const userRes = await db.collection('users').where(_buildUserQuery(uid)).get();
    if (userRes.data.length === 0) return { success: false, errCode: ERR.USER_NOT_FOUND };

    const user = userRes.data[0];
    return {
      success: true,
      hasUsedTrial: !!user.has_used_trial,
      accountLevel: user.account_level || 'BASIC',
      endDate: user.end_date || null
    };
  } catch (e) { return safeError('getTrialStatus', e); }
};

const activateTrial = async (event) => {
  const wxContext = cloud.getWXContext();
  const uid = wxContext.UID;
  if (!uid) return { success: false, errCode: 'NO_UID' };
  try {
    const [userRes, config] = await Promise.all([
      db.collection('users').where(_buildUserQuery(uid)).get(),
      getLevelConfig()
    ]);
    if (userRes.data.length === 0) return { success: false, errCode: ERR.USER_NOT_FOUND };

    const user = userRes.data[0];
    if (user.account_level !== 'BASIC') return { success: false, errCode: ERR.INVALID_ACCOUNT_LEVEL };
    if (user.has_used_trial) return { success: false, errCode: ERR.TRIAL_ALREADY_USED };

    const now = new Date();
    const utc8Now = new Date(now.getTime() + 8 * 3600 * 1000);
    const startStr = utc8Now.toISOString().slice(0, 10);
    const trialDurationDays = config.subscription_durations.TRIAL;
    const endStr = new Date(utc8Now.getTime() + trialDurationDays * 24 * 3600 * 1000).toISOString().slice(0, 10);

    await db.collection('users').doc(user._id).update({
      data: {
        account_level: 'TRIAL',
        has_used_trial: true,
        start_date: startStr,
        end_date: endStr,
        updateTime: db.serverDate()
      }
    });

    return { success: true, endDate: endStr };
  } catch (e) { return safeError('activateTrial', e); }
};

/**
 * 降级过期TRIAL用户到BASIC
 */
const downgradeTrial = async (event) => {
  const wxContext = cloud.getWXContext();
  const uid = wxContext.UID;

  try {
    const userRes = await db.collection('users').where(_buildUserQuery(uid)).get();
    if (userRes.data.length === 0) return { success: false, errCode: ERR.USER_NOT_FOUND };
    
    const user = userRes.data[0];
    if (user.account_level !== 'TRIAL') {
      return { success: false, errCode: ERR.INVALID_ACCOUNT_LEVEL, errMsg: 'Only TRIAL users can downgrade' };
    }
    
    // 使用UTC+8检查过期
    const utc8Today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
    if (user.end_date && user.end_date > utc8Today) {
      return { success: false, errCode: ERR.TRIAL_NOT_EXPIRED, errMsg: 'Trial not expired yet' };
    }
    
    await db.collection('users').doc(user._id).update({
      data: {
        account_level: 'BASIC',
        updateTime: db.serverDate()
      }
    });
    
    return { success: true, accountLevel: 'BASIC' };
  } catch (e) {
    return safeError('downgradeTrial', e);
  }
};

/**
 * 降级过期订阅（TRIAL / TEAM / CLUB → BASIC）
 * 含竞态保护，供前端 app.js 启动辅助调用
 */
const downgradeExpired = async (event) => {
  const wxContext = cloud.getWXContext();
  // HTTP 模式下 UID 由 runWithContext 注入，云函数模式下直接获取
  const uid = wxContext.UID;

  if (!uid) {
    return { success: false, errCode: 'NO_UID', errMsg: 'UID not found in context' };
  }

  try {
    const userRes = await db.collection('users').where(_buildUserQuery(uid)).get();
    if (userRes.data.length === 0) return { success: false, errCode: ERR.USER_NOT_FOUND };

    const user = userRes.data[0];

    if (!EXPIRABLE_LEVELS.includes(user.account_level)) {
      return { success: false, errCode: ERR.INVALID_ACCOUNT_LEVEL, errMsg: 'Only TRIAL/TEAM/CLUB users can downgrade' };
    }

    // 空值守卫：end_date 缺失时拒绝降级，防止数据异常用户被静默降级
    if (!user.end_date) {
      return { success: false, errCode: 'NO_END_DATE', errMsg: 'end_date missing, skip downgrade' };
    }

    const utc8Today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
    if (String(user.end_date) > utc8Today) {
      return { success: false, errCode: ERR.TRIAL_NOT_EXPIRED, errMsg: 'Subscription not expired yet' };
    }

    // 竞态保护：查 sub_subscriptions，防止刚续费的用户被降级
    try {
      const activeSub = await getUserSubscription(user.uid);
      if (activeSub && activeSub.endDate) {
        const activeEndStr = new Date(activeSub.endDate).toISOString().slice(0, 10);
        if (activeEndStr > utc8Today) {
          return { success: false, errCode: 'SUB_STILL_ACTIVE', errMsg: 'Active subscription found, skip downgrade' };
        }
      }
    } catch (subErr) {
      console.warn('[downgradeExpired] sub_subscriptions 检查失败，保守跳过（不阻止降级）:', subErr.message);
      return { success: false, errCode: 'SUB_CHECK_FAILED', errMsg: 'Could not verify subscription, safely skipped downgrade' };
    }

    await db.collection('users').doc(String(user._id)).update({
      data: {
        account_level: 'BASIC',
        end_date: null,
        updateTime: db.serverDate()
      }
    });

    console.log(`[downgradeExpired] 降级成功 uid=${uid} level=${user.account_level} end_date=${user.end_date} → BASIC`);
    return { success: true, accountLevel: 'BASIC' };
  } catch (e) {
    return safeError('downgradeExpired', e);
  }
};

/**
 * 解析微信手机号 code 并处理可能的账户迁移
 */
const resolvePhoneCode = async (event) => {
  const { phoneCode, phoneCloudID } = event;
  try {
    const res = await getPhoneNumber(phoneCode || phoneCloudID);
    if (!res.success || !res.phoneNumber) {
      return { success: false, errMsg: res.errMsg || '手机号解析失败' };
    }
    
    const phoneNumber = res.phoneNumber;
    const openId = cloud.getWXContext().OPENID;
    
    // [Migration] 检查该手机号是否已被其他账户占用
    const existingUser = await _findUserByPhone(phoneNumber);
    
    if (existingUser) {
        // 如果占用的账户不是当前的 openid，则提示该手机号已绑定
        // 这里的逻辑需要根据业务决定：是自动强制迁移，还是提示冲突。
        // 根据方案设计：loginUser 会处理换设备迁移，resolvePhoneCode 仅作冲突预警或辅助。
        const currentUserQuery = await db.collection('users').where({ _openid: openId }).field({ uid: true }).get();
        const currentUid = currentUserQuery.data[0]?.uid;
        
        if (currentUid && existingUser.uid !== currentUid) {
            // 已有账号 A，现在用账号 B 尝试绑定已属于 A 的手机号
            return { success: true, phoneNumber, conflict: true, existingUid: existingUser.uid };
        }
    }
    
    return { success: true, phoneNumber };
  } catch (e) {
    return safeError('resolvePhoneCode', e);
  }
};

/**
 * 记录用户已阅读引导页状态
 */
const markGuideSeen = async (event) => {
  const { skeleton } = event;
  const wxContext = cloud.getWXContext();
  const openId = wxContext.OPENID;

  try {
    if (!openId) return { success: false, errMsg: 'No OpenID' };

    await db.collection('users').where({ _openid: openId }).update({
      data: {
        'settings.guideSeen': true,
        'settings.skeletonSeen': !!skeleton,
        updateTime: db.serverDate()
      }
    });

    return { success: true };
  } catch (e) {
    return safeError('markGuideSeen', e);
  }
};

/**
 * 获取用户当前 AI 分析积分余额
 */
const getAiCredits = async (event) => {
  const wxContext = cloud.getWXContext();
  const uid = wxContext.UID;

  try {
    const userRes = await db.collection('users').where(_buildUserQuery(uid)).get();
    if (userRes.data.length === 0) {
      return { success: false, errCode: ERR.USER_NOT_FOUND };
    }

    const user = userRes.data[0];
    return {
      success: true,
      bonusAiPoints: user.bonus_ai_points || 0
    };
  } catch (e) {
    return safeError('getAiCredits', e);
  }
};

module.exports = {
    loginUser, autoRegister, getReferralCode, updateReferralCode, updateUserProfile, searchUser, getUserStats,
    getTrialStatus, activateTrial, downgradeTrial, downgradeExpired, resolvePhoneCode, checkAndUpgradeUser, markGuideSeen, getAiCredits
};
