/**
 * 订阅支付模块入口
 * 对外暴露：init / getManifest / isUserLocked
 *
 * 主应用最小侵入（6 行）：
 *   const subscription = require('./modules/subscription');
 *   subscription.init({ db });
 *   // 路由注册（在 server.js 的 webhook 路由区）
 *   subscription.getManifest().webhookRoutes.forEach(r => {
 *     app[r.method.toLowerCase()](r.path, r.handlerFn);
 *   });
 */
const runtime = require('./runtime');
const manifest = require('./manifest');
const isUserLocked = require('./utils/isUserLocked');

/**
 * 初始化模块（应用启动时调用一次）
 * @param {Object} opts
 * @param {Object} opts.db - utils/db.js 导出的 dbExport
 * @param {Object} [opts.logger]
 * @param {Object} [opts.config]
 */
const init = (opts) => {
  runtime.init(opts);
};

/**
 * 获取模块声明（actions / webhookRoutes / publicActions / crons）
 * @returns {Object}
 */
const getManifest = () => manifest;

module.exports = {
  init,
  getManifest,
  isUserLocked
};
