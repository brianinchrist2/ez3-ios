/**
 * 订阅模块声明（actions / webhookRoutes / publicActions / crons）
 */

const manifest = {
  // 模块对外暴露的 action 名称 → handler 文件路径（相对于 services/）
  actions: {
    listPlans:           'PlanService.listActivePlans',
    createOrder:         'OrderService.createOrder',
    createEntrustOrder:  'OrderService.createEntrustOrder',
    paymentCallback:     'OrderService.handlePaymentCallback',
    getUserSubscription: 'SubscriptionService.getUserSubscription'
  },

  // Webhook 路由（微信支付回调等）
  webhookRoutes: [
    {
      method: 'POST',
      path: '/webhooks/subscription/payment',
      handler: 'OrderService.handlePaymentCallback'
    },
    {
      method: 'POST',
      path: '/webhooks/subscription/entrust-signing',
      handler: 'OrderService.handleEntrustSigningCallback'
    }
  ],

  // 不需要登录即可访问的 action
  publicActions: ['listPlans'],

  // 定时任务（预留）
  crons: [
    {
      name: 'processAutoRenewals',
      schedule: '0 2 * * *', // 每天凌晨 2 点执行
      handler: 'SubscriptionService.processAutoRenewals'
    }
  ]
};

module.exports = manifest;
