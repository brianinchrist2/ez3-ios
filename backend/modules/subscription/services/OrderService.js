/**
 * 订单服务
 *
 * createOrder          - 校验套餐 + 清理历史 pending + 落库 + 微信预下单
 * handlePaymentCallback - 验签 + 幂等 + MongoDB 事务写三表
 */
const ERROR_CODES = require('../config/error-codes');
const BILLING_TYPES = require('../config/billing-event-types');
const Plan = require('../domain/Plan');
const Order = require('../domain/Order');
const Subscription = require('../domain/Subscription');
const BillingEvent = require('../domain/BillingEvent');
const { generateOutTradeNo } = require('../utils/idempotency');
const { validateCents } = require('../utils/money');
const { computeLevelChange } = require('./SubscriptionService');
const { unifiedOrder, closeOrder, preEntrustSign, verifyV3CallbackSignature, decryptV3Resource } = require('../../../utils/wechat-api');
const { mongoClient, mongoDb } = require('../../../utils/db');


/**
 * 创建支付订单
 * 流程：校验套餐 → 关闭历史 pending → 落库 → 微信预下单 → 返回 payment 参数
 *
 * @param {Object} opts
 * @param {string} opts.userId
 * @param {string} opts.openid    - 微信 openid（统一下单必须）
 * @param {string} opts.planId
 * @param {number} opts.priceCents - 前端传入金额（分），必须匹配套餐
 * @returns {Promise<{ outTradeNo: string, payment: Object, plan: Object }>}
 */
const createOrder = async ({ userId, openid, planId, priceCents }) => {
  const effectiveUserId = userId || openid;

  // 1. 查找并校验套餐
  const plan = await Plan.findByPlanId(planId);
  if (!plan) {
    const err = new Error(`套餐不存在: ${planId}`);
    err.code = ERROR_CODES.SUB_PLAN_NOT_FOUND;
    throw err;
  }
  if (!plan.active) {
    const err = new Error(`套餐已下线: ${planId}`);
    err.code = ERROR_CODES.SUB_PLAN_INACTIVE;
    throw err;
  }

  // 2. 金额防篡改（前端不可信）
  if (!validateCents(priceCents) || priceCents !== plan.priceCents) {
    const err = new Error(`金额不匹配: 期望 ${plan.priceCents}，实际 ${priceCents}`);
    err.code = ERROR_CODES.SUB_ORDER_AMOUNT_MISMATCH;
    throw err;
  }

  // 3. 关闭该用户超 15 分钟的历史 pending 订单（幂等，失败不阻塞主流程）
  try {
    const expiredOrders = await Order.findExpiredPending(effectiveUserId, 15 * 60 * 1000);
    for (const old of expiredOrders) {
      await closeOrder(old.outTradeNo).catch(e =>
        console.warn(`[subscription] 关闭历史订单失败 ${old.outTradeNo}: ${e.message}`)
      );
      await Order.updateStatus(old.outTradeNo, 'CLOSED');
    }
  } catch (e) {
    console.warn(`[subscription] 清理 pending 订单失败: ${e.message} ${e.stack}`);
  }

  // 4. 生成单号并落库
  const outTradeNo = generateOutTradeNo();
  await Order.create({
    outTradeNo,
    userId: effectiveUserId,
    openid,
    planId,
    priceCents,
    status: 'PENDING',
    expiresAt: new Date(Date.now() + 30 * 60 * 1000)
  });

  // 5. 调用微信统一下单，获取 payment 参数（前端直接传给 wx.requestPayment）
  const { payment } = await unifiedOrder({
    outTradeNo,
    openid,
    body: plan.name || planId,
    totalFee: priceCents
  });

  return { success: true, outTradeNo, payment, plan };
};

/**
 * 处理微信支付 v3 回调
 * 流程：验签 → 解密 resource → 幂等检查 → MongoDB 事务（更新订单 + 写订阅 + 写计费事件）
 *
 * 在 server.js 中以 Express 路由挂载，不走 authMiddleware（微信回调无 JWT）。
 *
 * @param {Object} body    - 微信 v3 回调 POST body（express.json 已解析）
 * @param {Object} headers - 请求头（含 wechatpay-signature 等）
 * @param {string} rawBody - 原始请求体字符串（用于验签）
 * @returns {Promise<{ code: string, message: string }>}
 */
const handlePaymentCallback = async (body, headers, rawBody = '') => {
  // 1. v3 签名验签（使用微信支付公钥）
  const timestamp = headers['wechatpay-timestamp'];
  const nonce     = headers['wechatpay-nonce'];
  const signature = headers['wechatpay-signature'];

  if (rawBody && timestamp && signature) {
    if (!verifyV3CallbackSignature(timestamp, nonce, rawBody, signature)) {
      console.error('[subscription] v3 回调验签失败');
      return { code: 'FAIL', message: '验签失败' };
    }
  }

  // 2. 解密 resource（AEAD_AES_256_GCM）
  if (!body.resource) {
    console.error('[subscription] 回调缺少 resource 字段');
    return { code: 'SUCCESS', message: '成功' };
  }

  let transaction;
  try {
    transaction = decryptV3Resource(body.resource);
  } catch (e) {
    console.error('[subscription] v3 回调解密失败:', e.message);
    return { code: 'FAIL', message: '解密失败' };
  }

  const { trade_state, out_trade_no, transaction_id, amount, success_time } = transaction;

  // 3. 校验支付状态
  if (trade_state !== 'SUCCESS') {
    console.warn(`[subscription] 非成功支付回调 out_trade_no=${out_trade_no} trade_state=${trade_state}`);
    return { code: 'SUCCESS', message: '成功' };
  }

  const total_fee = amount?.total;

  // 4. 幂等检查：已处理过的 transactionId 直接返回
  const existing = await Order.findByTransactionId(transaction_id);
  if (existing) {
    console.log(`[subscription] 重复回调忽略 transaction_id=${transaction_id}`);
    return { code: 'SUCCESS', message: '成功' };
  }

  // 5. 查找订单（需处于 PENDING 状态）
  const order = await Order.findByOutTradeNo(out_trade_no);
  if (!order || order.status !== 'PENDING') {
    console.warn(`[subscription] 订单不存在或非 PENDING out_trade_no=${out_trade_no}`);
    return { code: 'SUCCESS', message: '成功' };
  }

  // 6. 金额对账（分）
  const paidFee = Number(total_fee);
  if (paidFee !== order.priceCents) {
    console.error(`[subscription] 金额不符 expected=${order.priceCents} actual=${paidFee}`);
    await BillingEvent.append({
      userId: order.userId,
      eventType: BILLING_TYPES.RECONCILE_MISMATCH,
      planId: order.planId,
      priceCents: paidFee,
      outTradeNo: out_trade_no,
      transactionId: transaction_id,
      note: `expected ${order.priceCents} got ${paidFee}`
    });
    return { code: 'SUCCESS', message: '成功' };
  }

  // 7. 查找套餐
  const plan = await Plan.findByPlanId(order.planId);
  if (!plan) {
    console.error(`[subscription] 套餐已消失 planId=${order.planId}`);
    return { code: 'SUCCESS', message: '成功' };
  }

  // 7a. AI 分析包：独立处理分支（不改 level，仅增加 bonus_ai_points）
  if (plan.type === 'AI_PACK') {
    const session = mongoClient.startSession();
    try {
      await session.withTransaction(async () => {
        const now = new Date();
        await mongoDb.collection('sub_orders').updateOne(
          { outTradeNo: out_trade_no, status: 'PENDING' },
          { $set: { status: 'PAID', transactionId: transaction_id, paidAt: now, updatedAt: now } },
          { session }
        );
        await mongoDb.collection('users').updateOne(
          { _openid: order.userId },
          { $inc: { bonus_ai_points: plan.aiCredits }, $set: { updatedAt: now } },
          { session }
        );
        await mongoDb.collection('sub_billing_events').insertOne({
          userId:        order.userId,
          eventType:     BILLING_TYPES.AI_CREDITS_ADDED,
          planId:        order.planId,
          priceCents:    order.priceCents,
          aiCredits:     plan.aiCredits,
          outTradeNo:    out_trade_no,
          transactionId: transaction_id,
          createdAt:     now
        }, { session });
      });
    } finally {
      await session.endSession();
    }
    console.log(`[subscription] AI分析包购买成功 out_trade_no=${out_trade_no} userId=${order.userId} credits=${plan.aiCredits}`);
    return { code: 'SUCCESS', message: '成功' };
  }

  // 8. 订阅套餐：查询用户当前订阅（计算续期/升级）
  const sub    = await Subscription.findByUserId(order.userId);
  // success_time 格式：2021-05-20T13:29:35+08:00，取前 10 位即 YYYY-MM-DD
  const paidAt = success_time ? success_time.slice(0, 10) : new Date().toISOString().slice(0, 10);

  // 从 users 表读取真实账户级别（TRIAL 用户没有 sub_subscriptions 记录，sub=null 会误判为 BASIC）
  const userRecord = await mongoDb.collection('users').findOne(
    { _openid: order.userId },
    { projection: { account_level: 1, end_date: 1 } }
  );
  const currentLevelFromUser = userRecord ? (userRecord.account_level || 'BASIC') : 'BASIC';

  const levelChange = computeLevelChange({
    currentLevel:   sub ? sub.level : currentLevelFromUser,
    currentEndDate: sub ? sub.endDate : (userRecord ? userRecord.end_date : null),
    buyLevel:       plan.level,
    durationDays:   plan.durationDays,
    paidAt
  });

  // 9. MongoDB 事务：原子写三表（订阅套餐路径）
  const session = mongoClient.startSession();
  try {
    await session.withTransaction(async () => {
      const ordersCol = mongoDb.collection('sub_orders');
      const subsCol   = mongoDb.collection('sub_subscriptions');
      const eventsCol = mongoDb.collection('sub_billing_events');
      const usersCol  = mongoDb.collection('users');
      const now       = new Date();

      await ordersCol.updateOne(
        { outTradeNo: out_trade_no, status: 'PENDING' },
        { $set: { status: 'PAID', transactionId: transaction_id, paidAt: now, updatedAt: now } },
        { session }
      );

      await subsCol.updateOne(
        { userId: order.userId },
        {
          $set: {
            level:     levelChange.newLevel,
            endDate:   levelChange.newEndDate,
            planId:    order.planId,
            updatedAt: now
          },
          $setOnInsert: { createdAt: now }
        },
        { upsert: true, session }
      );

      await usersCol.updateOne(
        { _openid: order.userId },
        {
          $set: {
            account_level: levelChange.newLevel,
            end_date: levelChange.newEndDate,
            lockedAt: null,
            updatedAt: now
          }
        },
        { session }
      );

      await eventsCol.insertMany([
        {
          userId:        order.userId,
          eventType:     BILLING_TYPES.PAID,
          planId:        order.planId,
          priceCents:    order.priceCents,
          outTradeNo:    out_trade_no,
          transactionId: transaction_id,
          createdAt:     now
        },
        {
          userId:        order.userId,
          eventType:     BILLING_TYPES.LEVEL_CHANGED,
          planId:        order.planId,
          fromLevel:     sub ? sub.level : currentLevelFromUser,
          toLevel:       levelChange.newLevel,
          newEndDate:    levelChange.newEndDate,
          outTradeNo:    out_trade_no,
          ...(levelChange.teamDaysForfeited ? { teamDaysForfeited: levelChange.teamDaysForfeited } : {}),
          createdAt:     now
        }
      ], { session });
    });
  } finally {
    await session.endSession();
  }

  console.log(`[subscription] 支付成功 out_trade_no=${out_trade_no} userId=${order.userId} level=${levelChange.newLevel}`);
  return { code: 'SUCCESS', message: '成功' };
};

/**
 * 创建预签约订单（委托代扣）
 * 流程：校验套餐 → 落库 → 微信预签约 → 返回跳转参数
 *
 * @param {Object} opts
 * @param {string} opts.userId
 * @param {string} opts.openid
 * @param {string} opts.planId
 * @param {number} opts.priceCents
 * @returns {Promise<{ preEntrustwebId: string, sign: string, ... }>}
 */
const createEntrustOrder = async ({ userId, openid, planId, priceCents }) => {
  const effectiveUserId = userId || openid;

  // 1. 查找并校验套餐
  const plan = await Plan.findByPlanId(planId);
  if (!plan) {
    const err = new Error(`套餐不存在: ${planId}`);
    err.code = ERROR_CODES.SUB_PLAN_NOT_FOUND;
    throw err;
  }

  // 2. 金额校验
  if (!validateCents(priceCents) || priceCents !== plan.priceCents) {
    const err = new Error(`金额不匹配: 期望 ${plan.priceCents}，实际 ${priceCents}`);
    err.code = ERROR_CODES.SUB_ORDER_AMOUNT_MISMATCH;
    throw err;
  }

  // 3. 生成商户协议号（这里复用 outTradeNo 逻辑，但前缀可区分）
  const outContractCode = `CTR_${Date.now()}_${Math.random().toString(36).slice(-6)}`;
  
  // 4. 落库记录：创建一个处于 'SIGNING' 状态的订单
  const outTradeNo = generateOutTradeNo();
  await Order.create({
    outTradeNo,
    userId: effectiveUserId,
    openid,
    planId,
    priceCents,
    status: 'SIGNING', // 特殊状态，表示正在签约
    outContractCode,
    expiresAt: new Date(Date.now() + 2 * 3600 * 1000) // 预签约有效期通常较长
  });

  // 5. 调用微信预签约接口
  const templateId = process.env.WXPAY_ENTRUST_PLAN_ID;
  if (!templateId) throw new Error('[subscription] 缺少环境变量 WXPAY_ENTRUST_PLAN_ID');
  const entrustRes = await preEntrustSign({
    templateId,
    outContractCode,
    openid,
    contractNotifyUrl: process.env.WXPAY_ENTRUST_NOTIFY_URL
  });

  return {
    success: true,
    preEntrustwebId: entrustRes.preEntrustwebId,
    redirectAppid:   entrustRes.redirectAppid,
    redirectPath:    entrustRes.redirectPath
  };
};

/**
 * 处理微信签约回调（委托代扣/扣费服务）
 * 流程：验签 → 解密 → 更新订单状态为 SIGNED → 更新订阅表 contractId
 */
const handleEntrustSigningCallback = async (body, headers, rawBody = '') => {
  // 1. 验签
  const timestamp = headers['wechatpay-timestamp'];
  const nonce     = headers['wechatpay-nonce'];
  const signature = headers['wechatpay-signature'];

  if (rawBody && timestamp && signature) {
    if (!verifyV3CallbackSignature(timestamp, nonce, rawBody, signature)) {
      return { code: 'FAIL', message: '验签失败' };
    }
  }

  // 2. 解密
  if (!body.resource) return { code: 'SUCCESS', message: '成功' };
  let event;
  try {
    event = decryptV3Resource(body.resource);
  } catch (e) {
    return { code: 'FAIL', message: '解密失败' };
  }

  const { contract_id, out_contract_code, contract_status, openid } = event;

  // 3. 查找订单
  const order = await Order.findByOutContractCode(out_contract_code);
  if (!order) {
    console.warn(`[subscription] 签约回调找不到订单: ${out_contract_code}`);
    return { code: 'SUCCESS', message: '成功' };
  }

  // 4. 事务处理
  const session = mongoClient.startSession();
  try {
    await session.withTransaction(async () => {
      const ordersCol = mongoDb.collection('sub_orders');
      const subsCol   = mongoDb.collection('sub_subscriptions');
      const usersCol  = mongoDb.collection('users');
      const now       = new Date();

      // 更新订单状态
      await ordersCol.updateOne(
        { outTradeNo: order.outTradeNo },
        { $set: { status: contract_status === 'ADD' ? 'SIGNED' : 'TERMINATED', contractId: contract_id, updatedAt: now } },
        { session }
      );

      if (contract_status === 'ADD') {
        // 更新用户订阅信息
        await subsCol.updateOne(
          { userId: order.userId },
          { $set: { contractId: contract_id, autoRenew: true, updatedAt: now } },
          { upsert: true, session }
        );
        // 同步到 users 表
        await usersCol.updateOne(
          { _openid: order.userId },
          { $set: { autoRenew: true, updatedAt: now } },
          { session }
        );
      } else if (contract_status === 'TERMINATED') {
        await subsCol.updateOne(
          { userId: order.userId },
          { $set: { autoRenew: false, updatedAt: now } },
          { session }
        );
        await usersCol.updateOne(
          { _openid: order.userId },
          { $set: { autoRenew: false, updatedAt: now } },
          { session }
        );
      }
    });
  } finally {
    await session.endSession();
  }

  return { code: 'SUCCESS', message: '成功' };
};


module.exports = { createOrder, handlePaymentCallback, createEntrustOrder, handleEntrustSigningCallback };
