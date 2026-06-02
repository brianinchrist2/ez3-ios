/**
 * 订阅服务（核心业务逻辑）
 * 等级优先级：BASIC(0) < TEAM(10) < CLUB(20)
 */
const ERROR_CODES = require('../config/error-codes');
const Subscription = require('../domain/Subscription');

const LEVEL_RANK = {
  BASIC: 0,
  TEAM: 10,
  CLUB: 20
};

/**
 * 计算等级变更结果（纯函数，无副作用）
 *
 * 业务规则矩阵：
 * | 当前等级        | 购买等级        | 规则                                      |
 * |----------------|----------------|------------------------------------------|
 * | BASIC          | TEAM 或 CLUB   | newEndDate = paidAt + durationDays        |
 * | TEAM 未过期    | TEAM（续期）   | newEndDate = max(currentEnd, paidAt) + n  |
 * | TEAM 未过期    | CLUB（升级）   | newEndDate = paidAt + n（TEAM 作废）      |
 * | CLUB 未过期    | CLUB（续期）   | newEndDate = max(currentEnd, paidAt) + n  |
 * | CLUB 未过期    | TEAM           | 抛出 SUB_DOWNGRADE_NOT_ALLOWED            |
 *
 * @param {Object} opts
 * @param {string} opts.currentLevel  - 当前等级（'BASIC'|'TEAM'|'CLUB'）
 * @param {string|null} opts.currentEndDate - 当前到期日 'YYYY-MM-DD'，BASIC 传 null
 * @param {string} opts.buyLevel      - 购买套餐等级
 * @param {number} opts.durationDays  - 套餐天数
 * @param {string} opts.paidAt        - 支付日期 'YYYY-MM-DD'
 * @returns {{ newLevel: string, newEndDate: string, teamDaysForfeited?: number }}
 */
const computeLevelChange = ({ currentLevel, currentEndDate, buyLevel, durationDays, paidAt }) => {
  const currentRank = LEVEL_RANK[currentLevel] ?? 0;
  const buyRank = LEVEL_RANK[buyLevel];

  // 降级禁止：当前等级高于购买等级（且当前不是 BASIC）
  if (currentRank > buyRank) {
    const err = new Error('不允许降级订阅');
    err.code = ERROR_CODES.SUB_DOWNGRADE_NOT_ALLOWED;
    throw err;
  }

  // 同级续期或跨级升级的基准日期
  const addDays = (dateStr, n) => {
    const d = new Date(dateStr);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };

  // BASIC → 任何高级：直接从支付日开始计算
  if (currentLevel === 'BASIC' || !currentEndDate) {
    return {
      newLevel: buyLevel,
      newEndDate: addDays(paidAt, durationDays)
    };
  }

  // 同级续期：从 max(currentEnd, paidAt) 开始延续
  if (currentLevel === buyLevel) {
    const baseDate = currentEndDate > paidAt ? currentEndDate : paidAt;
    return {
      newLevel: buyLevel,
      newEndDate: addDays(baseDate, durationDays)
    };
  }

  // 升级（currentRank < buyRank，且 current 非 BASIC）
  // TEAM 未过期 → CLUB：TEAM 剩余天数作废，从 paidAt 开始计算
  const paidAtDate = new Date(paidAt);
  const currentEndDateObj = new Date(currentEndDate);
  const msPerDay = 86400 * 1000;
  const teamDaysForfeited = Math.max(
    0,
    Math.ceil((currentEndDateObj.getTime() - paidAtDate.getTime()) / msPerDay)
  );

  return {
    newLevel: buyLevel,
    newEndDate: addDays(paidAt, durationDays),
    teamDaysForfeited
  };
};

/**
 * 获取用户当前订阅信息
 * @param {string} userId
 * @returns {Promise<Object|null>}
 */
const getUserSubscription = async (userId) => {
  return Subscription.findByUserId(userId);
};

const Plan = require('../domain/Plan');
const Order = require('../domain/Order');
const { generateOutTradeNo } = require('../utils/idempotency');
const { applyEntrustDeduction } = require('../../../utils/wechat-api');

// ... (existing code)

/**
 * 执行自动续费扫描与扣款
 * 流程：查找需续费记录 → 创建订单 → 调用微信扣款
 */
const processAutoRenewals = async () => {
  const needs = await Subscription.findNeedRenewal(24);
  let processed = 0;
  let errors = 0;

  for (const sub of needs) {
    try {
      // 1. 获取套餐信息
      const plan = await Plan.findByPlanId(sub.planId);
      if (!plan) continue;

      // 2. 创建一个 PENDING 状态的扣款单
      const outTradeNo = generateOutTradeNo();
      await Order.create({
        outTradeNo,
        userId: sub.userId,
        planId: sub.planId,
        priceCents: plan.priceCents,
        status: 'PENDING',
        isAutoRenewal: true,
        contractId: sub.contractId
      });

      // 3. 发起免密扣款
      await applyEntrustDeduction({
        contractId: sub.contractId,
        outTradeNo,
        description: `自动续费: ${plan.name || plan.planId}`,
        amount: plan.priceCents
      });

      processed++;
    } catch (e) {
      console.error(`[subscription] 自动续费失败 userId=${sub.userId}:`, e.message);
      errors++;
    }
  }

  return { processed, errors };
};

module.exports = {
  computeLevelChange,
  getUserSubscription,
  LEVEL_RANK,
  processAutoRenewals
};
