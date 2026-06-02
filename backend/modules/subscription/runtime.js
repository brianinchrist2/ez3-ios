/**
 * 订阅模块内部单例（runtime）
 * 持有 db / logger / config，通过 init() 注入
 */

let _db = null;
let _logger = console;
let _config = {};

const runtime = {
  get db() { return _db; },
  get logger() { return _logger; },
  get config() { return _config; },

  /**
   * 初始化 runtime（在主应用启动时调用一次）
   * @param {Object} opts
   * @param {Object} opts.db - MongoDB CollectionAdapter 实例（来自 utils/db.js 的 dbExport）
   * @param {Object} [opts.logger] - 日志对象（默认 console）
   * @param {Object} [opts.config] - 额外配置
   */
  init({ db, logger, config } = {}) {
    if (db !== undefined) _db = db;
    if (logger !== undefined) _logger = logger;
    if (config !== undefined) _config = config;
  }
};

module.exports = runtime;
