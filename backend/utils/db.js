/**
 * File Name: db.js
 * File Path: cloudfunctions/endzoneFunctions/utils/db.js
 * Description: MongoDB Atlas adapter + AsyncLocalStorage context for openId injection.
 *              wx-server-sdk / TCB dependency fully removed.
 */
const { MongoClient, ObjectId } = require('mongodb');
const { AsyncLocalStorage } = require('async_hooks');

// ── DNS override for MongoDB Atlas (local wrangler dev only) ─────────────────
// DOVE's fake-ip DNS can't resolve *.59etjxu.mongodb.net (fallback DNS is GFW-blocked).
// This patch intercepts dns.lookup for Atlas nodes and returns known IPs so the TCP
// connection can be established while keeping proper hostnames for TLS SNI.
if (process.env.NO_HTTPS_AGENT === '1') {
  try {
    const dns = require('dns');
    const _ATLAS_IPS = {
      'ac-6kdc9hg-shard-00-00.59etjxu.mongodb.net': '159.143.175.68',
      'ac-6kdc9hg-shard-00-01.59etjxu.mongodb.net': '159.143.175.86',
      'ac-6kdc9hg-shard-00-02.59etjxu.mongodb.net': '159.143.160.154',
    };
    const _origLookup = dns.lookup.bind(dns);
    dns.lookup = function patchedLookup(hostname, options, callback) {
      const ip = _ATLAS_IPS[hostname];
      if (ip) {
        const cb = typeof options === 'function' ? options : callback;
        if (typeof cb === 'function') return cb(null, ip, 4);
      }
      return _origLookup(hostname, options, callback);
    };
    console.log('[DB] DNS patch applied for MongoDB Atlas hosts');
  } catch (_) {}
}

const als = new AsyncLocalStorage();

// ── DB operation timeout ──────────────────────────────────────────────────────
// MongoDB driver's serverSelectionTimeoutMS fires via EventEmitter 'error' events.
// worker.js absorbs bare 'error' events to prevent isolate crashes — but this means
// the driver's timeout error never reaches the pending cursor.toArray() Promise,
// which then hangs until CF's 30-second wall-clock limit fires (error 1101).
//
// Fix: wrap every async MongoDB call in Promise.race() with a native setTimeout.
// CF Workers' setTimeout IS reliable regardless of EventEmitter patching.
//
// Two timeout tiers:
//   DB_CONNECT_TIMEOUT_MS — initial client.connect() on cold Atlas M0 can take 5-20s
//   DB_OP_TIMEOUT_MS      — individual queries on an established connection are fast;
//                           tight bound so cold-path total stays well under CF's 30s limit
//   Total worst-case: 18s (connect) + 8s (one query) = 26s < 30s (with 4s headroom for overhead/parallelism)
const DB_CONNECT_TIMEOUT_MS = 18000;
const DB_OP_TIMEOUT_MS = 8000;

function withDbTimeout(promise, label, ms) {
  const timeout = ms || DB_OP_TIMEOUT_MS;
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(
        () => reject(new Error(`DB_TIMEOUT: ${label || 'operation'} exceeded ${timeout}ms`)),
        timeout
      )
    )
  ]);
}

// ── Lazy MongoDB connection ───────────────────────────────────────────────────
// In Cloudflare Workers, process.env secrets are injected per-request via bootstrapEnv().
// All connection state is created lazily so it reads process.env AFTER bootstrapEnv runs.

let _client = null;
let _connectPromise = null;
let _mongoDb = null;

function _getOrCreateClient() {
  if (_client) return _client;
  const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
  if (!uri) {
    console.error('[DB] FATAL: MONGO_URI is not set. Database connection impossible.');
    return null;
  }
  _client = new MongoClient(uri, {
    minPoolSize: 0,
    maxPoolSize: 3,
    connectTimeoutMS: 10000,
    serverSelectionTimeoutMS: 12000,
    serverMonitoringMode: 'poll',
  });
  const absorb = (err) => {
    console.error('[DB] error absorbed:', err?.message || String(err));
  };
  // Absorb client-level and any immediately-available topology errors.
  _client.on('error', absorb);
  try { _client.topology?.on('error', absorb); } catch (_) {}

  // Add error absorbers to server monitors and connection pools AS THEY ARE CREATED.
  // These events fire during client.connect() — before our post-connect .then() runs —
  // so this is the only safe place to attach handlers before the first error can fire.
  _client.on('topologyOpening', () => {
    try { _client.topology?.on('error', absorb); } catch (_) {}
  });
  _client.on('serverOpening', ({ address }) => {
    try {
      const server = _client.topology?.s?.servers?.get(address);
      if (server) {
        try { server.on('error', absorb); } catch (_) {}
        try { server.monitor?.on('error', absorb); } catch (_) {}
        try { server.s?.pool?.on('error', absorb); } catch (_) {}
      }
    } catch (_) {}
  });
  _client.on('connectionPoolCreated', ({ address }) => {
    try {
      const server = _client.topology?.s?.servers?.get(address);
      if (server) {
        try { server.s?.pool?.on('error', absorb); } catch (_) {}
      }
    } catch (_) {}
  });

  return _client;
}

function _getMongoDb() {
  if (_mongoDb) return _mongoDb;
  const client = _getOrCreateClient();
  if (!client) return null;
  const dbName = process.env.MONGODB_DB_NAME || 'endzone';
  _mongoDb = client.db(dbName);
  return _mongoDb;
}

const waitForConnection = async () => {
  const client = _getOrCreateClient();
  if (!client) return;
  if (!_connectPromise) {
    console.log('[DB] Starting connect() to MongoDB...');
    _connectPromise = withDbTimeout(client.connect(), 'connect', DB_CONNECT_TIMEOUT_MS)
      .then(() => { console.log('>>> [DB] Connected to MongoDB Atlas'); })
      .catch(err => {
        console.error('[DB] Connection Error:', err.message, '| code:', err.code, '| name:', err.name);
        _connectPromise = null; // reset so next request retries
      });
  }
  await _connectPromise;
};

// ── Context (openId injected by server.js from x-wx-openid header) ───────────

const cloudExport = {
  getWXContext: () => {
    const store = als.getStore() || {};
    return {
      OPENID:  store.openId  || 'dev-openid',
      UID:     store.uid     || null,
      APPID:   store.appId   || 'dev-appid',
      UNIONID: store.unionId || ''
    };
  }
};

const runWithContextExport = (ctx, fn) => als.run(ctx, fn);

// ── MongoDB query builder ─────────────────────────────────────────────────────

const parseUpdateData = (data) => {
  const $set = {};
  const $pull = {};
  const $addToSet = {};
  const $inc = {};
  const $unset = {};

  for (const [key, value] of Object.entries(data)) {
    if (value && typeof value === 'object' && value._op) {
      if (value._op === 'pull') $pull[key] = value.val;
      else if (value._op === 'addToSet') {
        if (value.val && value.val._op === 'each') {
          $addToSet[key] = { $each: value.val.val };
        } else {
          $addToSet[key] = value.val;
        }
      }
      else if (value._op === 'inc') $inc[key] = value.val;
      else if (value._op === 'set') $set[key] = value.val;
      else if (value._op === 'unset') $unset[key] = '';
    } else {
      $set[key] = value;
    }
  }

  const updateObj = {};
  if (Object.keys($set).length > 0) updateObj.$set = $set;
  if (Object.keys($pull).length > 0) updateObj.$pull = $pull;
  if (Object.keys($addToSet).length > 0) updateObj.$addToSet = $addToSet;
  if (Object.keys($inc).length > 0) updateObj.$inc = $inc;
  if (Object.keys($unset).length > 0) updateObj.$unset = $unset;
  return updateObj;
};

const buildMongoQuery = (cond) => {
  if (!cond) return {};
  if (cond._op === 'expr') return { $expr: cond.val };
  if (cond._op === 'or' || cond._op === 'and') {
    const op = '$' + cond._op;
    return { [op]: cond.val.map(c => buildMongoQuery(c)) };
  }
  const mongoCond = {};
  for (const [key, value] of Object.entries(cond)) {
    if (value && typeof value === 'object' && value._op) {
      if (value._op === 'or' || value._op === 'and') {
        const op = '$' + value._op;
        mongoCond[op] = mongoCond[op] || [];
        const valArray = Array.isArray(value.val) ? value.val : [value.val];
        valArray.forEach(v => {
          const mappedV = (v && v._op) ? { ['$' + v._op]: v.val } : v;
          mongoCond[op].push({ [key]: mappedV });
        });
      } else {
        mongoCond[key] = { ['$' + value._op]: value.val };
      }
    } else {
      mongoCond[key] = value;
    }
  }
  return mongoCond;
};

class QueryBuilder {
  constructor(col, cond) {
    this.col = col;
    this.cond = buildMongoQuery(cond);
    this.options = { projection: {} };
    this.sortObj = {};
    this.limitCount = null;
    this.skipCount = null;
  }
  field(fields) {
    for (const [key, val] of Object.entries(fields)) {
      this.options.projection[key] = val === true ? 1 : val;
    }
    return this;
  }
  orderBy(field, direction) {
    this.sortObj[field] = direction === 'desc' ? -1 : 1;
    return this;
  }
  limit(count) { this.limitCount = count; return this; }
  skip(count)  { this.skipCount  = count; return this; }
  async get() {
    let cursor = this.col.find(this.cond, this.options);
    if (Object.keys(this.sortObj).length > 0) cursor = cursor.sort(this.sortObj);
    if (this.skipCount  !== null) cursor = cursor.skip(this.skipCount);
    if (this.limitCount !== null) cursor = cursor.limit(this.limitCount);
    const data = await withDbTimeout(cursor.toArray(), 'find');
    return { data };
  }
  async count() {
    const total = await withDbTimeout(this.col.countDocuments(this.cond), 'count');
    return { total };
  }
  async update({ data }) {
    const res = await withDbTimeout(this.col.updateMany(this.cond, parseUpdateData(data)), 'updateMany');
    return { stats: { updated: res.modifiedCount || 0 } };
  }
  async remove() {
    const res = await withDbTimeout(this.col.deleteMany(this.cond), 'deleteMany');
    return { stats: { removed: res.deletedCount || 0 } };
  }
}

class CollectionAdapter {
  constructor(name) {
    this.name = name;
  }
  get col() {
    const mdb = _getMongoDb();
    if (!mdb) throw new Error('[DB] MongoDB not connected — MONGO_URI may not be set');
    return mdb.collection(this.name);
  }
  async findOneAndUpdate(filter, update, options = {}) {
    const mongoFilter = buildMongoQuery(filter || {});
    const mongoUpdate = (update && update.data)
      ? parseUpdateData(update.data)
      : update;

    const mongoOptions = {
      returnDocument: 'after',
      includeResultMetadata: true,
      ...options
    };

    const res = await withDbTimeout(this.col.findOneAndUpdate(mongoFilter, mongoUpdate, mongoOptions), 'findOneAndUpdate');
    if (res && Object.prototype.hasOwnProperty.call(res, 'value')) {
      return res.value;
    }
    return res || null;
  }
  doc(id) {
    return {
      get: async () => {
        const data = await withDbTimeout(this.col.findOne({ _id: id }), 'findOne');
        return { data };
      },
      update: async ({ data }) => {
        const res = await withDbTimeout(this.col.updateOne({ _id: id }, parseUpdateData(data)), 'updateOne');
        return { stats: { updated: res.modifiedCount || 0 } };
      },
      remove: async () => {
        const res = await withDbTimeout(this.col.deleteOne({ _id: id }), 'deleteOne');
        return { stats: { removed: res.deletedCount || 0 } };
      }
    };
  }
  where(cond)        { return new QueryBuilder(this.col, cond); }
  field(fields)      { return new QueryBuilder(this.col, {}).field(fields); }
  limit(count)       { return new QueryBuilder(this.col, {}).limit(count); }
  skip(count)        { return new QueryBuilder(this.col, {}).skip(count); }
  orderBy(f, d)      { return new QueryBuilder(this.col, {}).orderBy(f, d); }
  async get()        { return new QueryBuilder(this.col, {}).get(); }

  async add({ data }) {
    if (!data._id) data._id = new ObjectId().toString();
    await withDbTimeout(this.col.insertOne(data), 'insertOne');
    return { _id: data._id };
  }
  async count() {
    const total = await withDbTimeout(this.col.countDocuments(), 'count');
    return { total };
  }
  aggregate() {
    let pipeline = [];
    const col = this.col;
    const agg = {
      match:     (cond) => { pipeline.push({ $match: buildMongoQuery(cond) }); return agg; },
      sort:      (s)    => { pipeline.push({ $sort: s });  return agg; },
      skip:      (c)    => { pipeline.push({ $skip: c });  return agg; },
      limit:     (c)    => { pipeline.push({ $limit: c }); return agg; },
      lookup:    (cfg)  => { pipeline.push({ $lookup: cfg }); return agg; },
      project:   (cfg)  => { pipeline.push({ $project: cfg }); return agg; },
      addFields: (cfg)  => { pipeline.push({ $addFields: cfg }); return agg; },
      group:     (cfg)  => { pipeline.push({ $group: cfg }); return agg; },
      count:     (f)    => { pipeline.push({ $count: f }); return agg; },
      unwind:    (path) => { pipeline.push({ $unwind: path }); return agg; },
      end:  async () => { const list = await withDbTimeout(col.aggregate(pipeline).toArray(), 'aggregate'); return { list }; },
      done: async () => { const list = await withDbTimeout(col.aggregate(pipeline).toArray(), 'aggregate'); return { list }; }
    };
    return agg;
  }
}

const dbExport = {
  collection: (name) => new CollectionAdapter(name),
  serverDate: () => new Date(),
  RegExp: ({ regexp, options }) => new RegExp(regexp, options)
  // command 在 _Export 定义后追加（避免循环引用）
};

class Command {
  constructor(op, val) { this._op = op; this.val = val; }
  and(other) { return new Command('and', [this, other]); }
  or(other)  { return new Command('or',  [this, other]); }
}

const _Export = {
  // 兼容 CloudBase 风格：在 dbExport 上暴露同样的命令操作符
  in:     (arr) => new Command('in',  arr),
  or:     (arr) => new Command('or',  arr),
  and:    (arr) => new Command('and', arr),
  eq:     (val) => new Command('eq',  val),
  neq:    (val) => new Command('ne',  val),
  ne:     (val) => new Command('ne',  val),
  gt:     (val) => new Command('gt',  val),
  gte:    (val) => new Command('gte', val),
  lt:     (val) => new Command('lt',  val),
  lte:    (val) => new Command('lte', val),
  exists: (val) => new Command('exists', val),
  pull:   (val) => ({ _op: 'pull',   val }),
  addToSet: (val) => ({ _op: 'addToSet', val }),
  inc:    (val) => ({ _op: 'inc',    val }),
  set:    (val) => ({ _op: 'set',    val }),
  each:   (arr) => ({ _op: 'each',   val: arr }),
  expr:   (expr) => new Command('expr', expr),
  remove: ()    => ({ _op: 'unset' }),
};

const $Export = {
  arrayElemAt: (arr) => ({ $arrayElemAt: arr }),
  cond:     (cfg) => ({ $cond: cfg }),
  ifNull:   (arr) => ({ $ifNull: arr }),
  eq:       (arr) => ({ $eq:  arr }),
  ne:       (arr) => ({ $ne:  arr }),
  gt:       (arr) => ({ $gt:  arr }),
  gte:      (arr) => ({ $gte: arr }),
  lt:       (arr) => ({ $lt:  arr }),
  lte:      (arr) => ({ $lte: arr }),
  and:      (arr) => ({ $and: arr }),
  or:       (arr) => ({ $or:  arr }),
  not:      (arr) => ({ $not: arr }),
  size:     (expr) => ({ $size:     expr }),
  sum:      (expr) => ({ $sum:      expr }),
  avg:      (expr) => ({ $avg:      expr }),
  min:      (expr) => ({ $min:      expr }),
  max:      (expr) => ({ $max:      expr }),
  first:    (expr) => ({ $first:    expr }),
  last:     (expr) => ({ $last:     expr }),
  add:      (arr) => ({ $add:      arr }),
  subtract: (arr) => ({ $subtract: arr }),
  multiply: (arr) => ({ $multiply: arr }),
  divide:   (arr) => ({ $divide:   arr }),
  concat:   (arr) => ({ $concat:   arr }),
  toString: (expr) => ({ $toString: expr }),
  toDate:   (expr) => ({ $toDate:   expr }),
  pipeline: () => {
    const stages = [];
    const builder = {
      match:     (cond) => { stages.push({ $match: buildMongoQuery(cond) }); return builder; },
      limit:     (n)    => { stages.push({ $limit: n });  return builder; },
      skip:      (n)    => { stages.push({ $skip:  n });  return builder; },
      sort:      (s)    => { stages.push({ $sort:  s });  return builder; },
      project:   (cfg)  => { stages.push({ $project:   cfg }); return builder; },
      addFields: (cfg)  => { stages.push({ $addFields: cfg }); return builder; },
      group:     (cfg)  => { stages.push({ $group:     cfg }); return builder; },
      unwind:    (path) => { stages.push({ $unwind: path }); return builder; },
      done: () => stages,
    };
    return builder;
  },
};

// 在 _Export 定义后挂到 dbExport 上，让 runtime.db.command.lt(...) 风格可用
dbExport.command = _Export;

module.exports = {
  cloud: cloudExport,
  db:    dbExport,
  _:     _Export,
  $:     $Export,
  runWithContext: runWithContextExport,
  waitForConnection,
  // Lazy accessors: safe to call at any time (before or after bootstrapEnv)
  get mongoClient() { return _getOrCreateClient(); },
  get mongoDb() { return _getMongoDb(); },
};
