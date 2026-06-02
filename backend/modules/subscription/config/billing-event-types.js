/**
 * 计费事件类型枚举（append-only 审计日志）
 */
const BILLING_EVENT_TYPES = {
  PAID:             'paid',            // 支付成功
  LEVEL_CHANGED:    'level_changed',   // 等级变更（含升级/续期）
  REFUNDED:         'refunded',        // 退款成功
  EXPIRED:          'expired',         // 会员到期降级
  ORDER_CLOSED:     'order_closed',    // 订单关闭（超时未支付）
  RECONCILE_MISMATCH: 'reconcile_mismatch', // 金额对账不符（需人工复核）
  AI_CREDITS_ADDED:  'ai_credits_added'     // AI 分析包购买成功
};

module.exports = BILLING_EVENT_TYPES;
