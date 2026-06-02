const { db } = require('./db');
const ERR = require('./error-codes');
const {
  normalizeLevel,
  buildQuotaKey,
  generateRequestId
} = require('./helpers');
const RegistryValidator = require('./RegistryValidator');
const SimpleCache = require('./cache');

const _registryCache = new SimpleCache(1000 * 60 * 1); // 1 min TTL

class PermissionService {
  constructor(deps = {}) {
    this.db = deps.db || db;
  }

  async _getRegistry() {
    const cached = _registryCache.peek('registry');
    if (cached !== undefined) return cached;

    try {
      const res = await this.db.collection('system_configs').doc('feature_registry').get();
      if (res.data && res.data.features) {
        RegistryValidator.validate(res.data);
        _registryCache.set('registry', res.data.features);
        return res.data.features;
      }
    } catch (e) {
      console.error('[PermissionService] Registry load error:', e);
    }

    // Fallback: return stale cache (now expired) or empty
    return _registryCache.peek('registry') || {};
  }

  async _getUser(uid) {
    const res = await this.db.collection('users').where({ uid }).get();
    return res.data && res.data[0] ? res.data[0] : null;
  }

  async _getFeatureConfig(featureId) {
    const registry = await this._getRegistry();
    const config = registry[featureId];
    if (config) {
      // Return a copy with _id set to featureId to keep compatibility
      return { ...config, _id: featureId };
    }
    return null;
  }

  async _getLedger(requestId) {
    const res = await this.db.collection('quota_ledger').doc(requestId).get();
    return res.data || null;
  }

  _deny(errCode, errMsg, data = {}) {
    return {
      allowed: false,
      success: false,
      errCode,
      errMsg,
      ...data,
      toErrorResponse() {
        return { success: false, errCode, errMsg, data };
      }
    };
  }

  _allow(data = {}) {
    return {
      allowed: true,
      success: true,
      ...data,
      toErrorResponse() {
        return { success: true, data };
      }
    };
  }

  async check(uid, featureId, options = {}) {
    const user = await this._getUser(uid);
    if (!user) return this._deny(ERR.USER_NOT_FOUND, 'User not found');

    const featureConfig = await this._getFeatureConfig(featureId);
    if (!featureConfig) return this._deny(ERR.PERMISSION_DENIED, 'Feature config missing');

    const level = normalizeLevel(user.account_level, user.end_date);
    const max = featureConfig.levels && typeof featureConfig.levels[level] === 'number'
      ? featureConfig.levels[level]
      : 0;
    const usageKey = buildQuotaKey(featureId, featureConfig);
    const current = user.quota && typeof user.quota[usageKey] === 'number' ? user.quota[usageKey] : 0;
    const delta = Number(options.delta || 1);

    if (current + delta > max) {
      // bonus fallback：订阅配额不足时，检查额外购买的 AI 次数
      const bonus = typeof user.bonus_ai_points === 'number' ? user.bonus_ai_points : 0;
      if (featureId === 'FEAT_AI_MONTHLY' && bonus >= delta) {
        return this._allow({ current, max, featureId, source: 'bonus', bonusRemaining: bonus });
      }
      return this._deny(ERR.QUOTA_EXCEEDED, 'Quota exceeded', { current, max, featureId });
    }

    return this._allow({ current, max, featureId });
  }

  async reserve(uid, featureId, delta = 1, options = {}) {
    const requestId = options.requestId || generateRequestId(uid, `reserve.${featureId}`);

    const existing = await this._getLedger(requestId);
    if (existing) {
      if (existing.status === 'CONFIRMED' || existing.status === 'RESERVED') {
        return this._allow({ requestId, idempotent: true });
      }
      if (existing.status === 'ROLLED_BACK') {
        return this._deny(ERR.INVALID_STATUS, 'Request already rolled back', { requestId });
      }
    }

    const user = await this._getUser(uid);
    if (!user) return this._deny(ERR.USER_NOT_FOUND, 'User not found', { requestId });

    const featureConfig = await this._getFeatureConfig(featureId);
    if (!featureConfig) return this._deny(ERR.PERMISSION_DENIED, 'Feature config missing', { requestId });

    const level = normalizeLevel(user.account_level, user.end_date);
    const max = featureConfig.levels && typeof featureConfig.levels[level] === 'number'
      ? featureConfig.levels[level]
      : 0;
    const usageKey = buildQuotaKey(featureId, featureConfig);
    const quotaField = `quota.${usageKey}`;

    const updatedUser = await this.db.collection('users').findOneAndUpdate(
      {
        uid,
        $expr: { $lte: [{ $ifNull: [`$${quotaField}`, 0] }, max - delta] }
      },
      {
        $inc: { [quotaField]: delta },
        $set: { lastKnownLevel: level }
      },
      { returnDocument: 'after' }
    );

    if (!updatedUser) {
      // bonus fallback：订阅扣额失败时，原子扣 bonus_ai_points
      if (featureId === 'FEAT_AI_MONTHLY') {
        const bonusUser = await this.db.collection('users').findOneAndUpdate(
          { uid, $expr: { $gte: [{ $ifNull: ['$bonus_ai_points', 0] }, delta] } },
          { $inc: { bonus_ai_points: -delta } },
          { returnDocument: 'after' }
        );
        if (bonusUser) {
          try {
            await this.db.collection('quota_ledger').add({
              data: {
                _id: requestId,
                uid,
                featureId,
                quotaKey: 'BONUS_AI',
                delta,
                source: 'bonus',
                status: 'RESERVED',
                resourceType: options.resourceType || null,
                resourceId: null,
                createdAt: new Date(),
                updatedAt: new Date(),
                expireAt: null
              }
            });
          } catch (ledgerErr) {
            // 补偿：ledger 写入失败则归还 bonus
            await this.db.collection('users').where({ uid }).update({
              data: { bonus_ai_points: { _op: 'inc', val: delta } }
            });
            return this._deny(ERR.SYSTEM_ERROR, 'Ledger creation failed (bonus)', { requestId, featureId });
          }
          return this._allow({ requestId, source: 'bonus' });
        }
      }
      const current = user.quota && typeof user.quota[usageKey] === 'number' ? user.quota[usageKey] : 0;
      return this._deny(ERR.QUOTA_EXCEEDED, 'Quota exceeded', { requestId, current, max, featureId });
    }

    try {
      await this.db.collection('quota_ledger').add({
        data: {
          _id: requestId,
          uid,
          featureId,
          quotaKey: usageKey,
          delta,
          status: 'RESERVED',
          resourceType: options.resourceType || null,
          resourceId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          expireAt: null
        }
      });
    } catch (ledgerErr) {
      // C-3 Compensation: If ledger insertion fails, rollback the quota deduction
      console.error(`[PermissionService] Ledger insertion failed for ${requestId}, rolling back quota:`, ledgerErr.message);
      await this.db.collection('users').where({ uid }).update({
        data: {
          [quotaField]: { _op: 'inc', val: -delta }
        }
      });
      return this._deny(ERR.SYSTEM_ERROR, 'Ledger creation failed', { requestId, featureId });
    }

    const current = updatedUser.quota && typeof updatedUser.quota[usageKey] === 'number'
      ? updatedUser.quota[usageKey]
      : 0;

    return this._allow({ requestId, current, max, featureId });
  }

  async confirm(requestId, uid, options = {}) {
    const entry = await this._getLedger(requestId);
    if (!entry) return { success: false, errCode: 'REQUEST_NOT_FOUND', errMsg: 'Request not found' };
    if (entry.uid !== uid) return { success: false, errCode: 'UNAUTHORIZED', errMsg: 'Not owner' };
    if (entry.status === 'CONFIRMED') return { success: true, idempotent: true };
    if (entry.status === 'ROLLED_BACK') return { success: false, errCode: 'INVALID_STATE', errMsg: 'Already rolled back' };

    const expireAt = new Date(Date.now() + 90 * 24 * 3600 * 1000);
    const updateRes = await this.db.collection('quota_ledger').where({
      _id: requestId,
      status: 'RESERVED'
    }).update({
      data: {
        status: 'CONFIRMED',
        resourceId: options.resourceId || entry.resourceId || null,
        updatedAt: new Date(),
        expireAt
      }
    });

    if (!updateRes.stats || updateRes.stats.updated !== 1) {
      const latest = await this._getLedger(requestId);
      if (latest && latest.status === 'CONFIRMED') return { success: true, idempotent: true };
      return { success: false, errCode: 'INVALID_STATE', errMsg: 'Unable to confirm in current state' };
    }

    return { success: true };
  }

  async rollback(requestId, uid) {
    const entry = await this._getLedger(requestId);
    if (!entry) return { success: false, errCode: 'REQUEST_NOT_FOUND', errMsg: 'Request not found' };
    if (entry.uid !== uid) return { success: false, errCode: 'UNAUTHORIZED', errMsg: 'Not owner' };
    if (entry.status === 'ROLLED_BACK') return { success: true, idempotent: true };
    if (entry.status === 'CONFIRMED') return { success: false, errCode: 'INVALID_STATE', errMsg: 'Already confirmed' };

    const updateRes = await this.db.collection('quota_ledger').where({
      _id: requestId,
      status: 'RESERVED'
    }).update({
      data: {
        status: 'ROLLED_BACK',
        updatedAt: new Date(),
        expireAt: new Date(Date.now() + 90 * 24 * 3600 * 1000)
      }
    });

    if (!updateRes.stats || updateRes.stats.updated !== 1) {
      const latest = await this._getLedger(requestId);
      if (latest && latest.status === 'ROLLED_BACK') return { success: true, idempotent: true };
      return { success: false, errCode: 'INVALID_STATE', errMsg: 'Unable to rollback in current state' };
    }

    const quotaField = `quota.${entry.quotaKey}`;
    await this.db.collection('users').where({ uid: entry.uid }).update({
      data: {
        [quotaField]: { _op: 'inc', val: -entry.delta }
      }
    });

    return { success: true };
  }
}

module.exports = PermissionService;
