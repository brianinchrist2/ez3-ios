/**
 * File Name: cache.js
 * File Path: cloudfunctions/endzoneFunctions/utils/cache.js
 * Version: v 1.0.0
 * Version Notes:
 * 1. [Feature] Unified TTL cache utility — replaces 3 independent ad-hoc
 *    implementations in helpers.js (getLevelConfig, getSafeUserUid) and
 *    PermissionService.js (_registryCache).
 */

class SimpleCache {
  /**
   * @param {number} ttlMs - Time-to-live in milliseconds
   */
  constructor(ttlMs) {
    this._ttl = ttlMs;
    this._store = new Map();
    this._pending = new Map(); // Track in-flight promises to deduplicate concurrent requests
  }

  /**
   * Get cached value or fetch fresh via fetcher.
   * @param {string} key
   * @param {Function} fetcher - async () => value
   * @returns {Promise<any>}
   */
  async get(key, fetcher) {
    // Check if already cached and not expired
    const entry = this._store.get(key);
    if (entry && Date.now() - entry.ts < this._ttl) {
      return entry.data;
    }

    // Check if a fetch is already in-flight for this key
    if (this._pending.has(key)) {
      return this._pending.get(key);
    }

    // Start new fetch and track the promise
    const promise = fetcher()
      .then(data => {
        this._store.set(key, { data, ts: Date.now() });
        this._pending.delete(key);
        return data;
      })
      .catch(err => {
        this._pending.delete(key);
        throw err;
      });

    this._pending.set(key, promise);
    return promise;
  }

  /**
   * Return cached value synchronously, or undefined if missing/expired.
   * @param {string} key
   */
  peek(key) {
    const entry = this._store.get(key);
    if (entry && Date.now() - entry.ts < this._ttl) return entry.data;
    return undefined;
  }

  /**
   * Manually set a value (e.g. after write-through).
   * @param {string} key
   * @param {any} data
   */
  set(key, data) {
    this._store.set(key, { data, ts: Date.now() });
  }

  /** Remove one entry */
  invalidate(key) {
    this._store.delete(key);
  }

  /** Flush all entries */
  clear() {
    this._store.clear();
  }
}

module.exports = SimpleCache;
