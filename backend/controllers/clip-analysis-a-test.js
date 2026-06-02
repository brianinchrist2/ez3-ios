/**
 * Manual test: Fix A verification
 * Verifies that getPlayUrl caches R2 URLs for 30 minutes
 */

class SimpleCache {
  constructor(ttlMs) {
    this._ttl = ttlMs;
    this._store = new Map();
    this._pending = new Map();
  }

  async get(key, fetcher) {
    const entry = this._store.get(key);
    if (entry && Date.now() - entry.ts < this._ttl) {
      return entry.data;
    }

    if (this._pending.has(key)) {
      return this._pending.get(key);
    }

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

  invalidate(key) {
    this._store.delete(key);
  }

  peek(key) {
    const entry = this._store.get(key);
    if (entry && Date.now() - entry.ts < this._ttl) return entry.data;
    return undefined;
  }
}

// Mock database
class MockDb {
  constructor() {
    this.queryCount = 0;
  }

  collection() {
    return {
      doc: (docId) => ({
        get: async () => {
          this.queryCount++;
          console.log(`  DB query #${this.queryCount}`);
          if (docId === 'missing') {
            return { data: null };
          }
          return {
            data: {
              _id: docId,
              category: 'Game',
              r2Url: 'https://r2.example.com/clips/test.mp4'
            }
          };
        },
        remove: async () => {
          console.log(`  DB delete called`);
          return { success: true };
        }
      })
    };
  }
}

// Error codes
const ERR = {
  MISSING_PARAMS: 'MISSING_PARAMS',
  NOT_FOUND: 'NOT_FOUND',
  CLIP_NOT_PLAYABLE: 'CLIP_NOT_PLAYABLE',
  CLIP_PATH_INVALID: 'CLIP_PATH_INVALID'
};

// Simplified getPlayUrl with cache
async function getPlayUrlA(cache, db, event) {
  const { clipId, teamId } = event;
  if (!clipId || !teamId) {
    return { success: false, errCode: ERR.MISSING_PARAMS, errMsg: 'clipId and teamId are required' };
  }

  try {
    const cacheKey = `play_url_${clipId}`;
    const cached = await cache.get(cacheKey, async () => {
      const res = await db.collection('ez_ai_analysis').doc(clipId).get();
      const clip = res.data;

      if (!clip) {
        const err = new Error('Clip not found');
        err.errCode = ERR.NOT_FOUND;
        throw err;
      }

      if (clip.category !== 'Game') {
        const err = new Error('Clip is not game footage');
        err.errCode = ERR.CLIP_NOT_PLAYABLE;
        throw err;
      }

      if (!clip.r2Url) {
        const err = new Error('Clip has no R2 path');
        err.errCode = ERR.CLIP_PATH_INVALID;
        throw err;
      }

      return { url: clip.r2Url };
    });

    return { success: true, url: cached.url };
  } catch (e) {
    if (e.errCode) {
      return { success: false, errCode: e.errCode, errMsg: e.message };
    }
    return { success: false, errMsg: e.message };
  }
}

// Test runner
async function runA_Test() {
  console.log('=== Fix A Test: getPlayUrl caching ===\n');

  const cache = new SimpleCache(30 * 60 * 1000); // 30 minutes
  const db = new MockDb();

  console.log('Test 1: First call triggers DB query');
  const result1 = await getPlayUrlA(cache, db, { clipId: 'clip1', teamId: 'team1' });
  console.log(`  Result: ${result1.success}, URL: ${result1.url}`);
  console.log(`  DB queries so far: ${db.queryCount}`);
  if (result1.success && result1.url === 'https://r2.example.com/clips/test.mp4' && db.queryCount === 1) {
    console.log('  ✅ PASS\n');
  } else {
    console.log('  ❌ FAIL\n');
  }

  console.log('Test 2: Second call hits cache (no DB query)');
  const result2 = await getPlayUrlA(cache, db, { clipId: 'clip1', teamId: 'team1' });
  console.log(`  Result: ${result2.success}, URL: ${result2.url}`);
  console.log(`  DB queries so far: ${db.queryCount}`);
  if (result2.success && result2.url === 'https://r2.example.com/clips/test.mp4' && db.queryCount === 1) {
    console.log('  ✅ PASS (cache hit, no new query)\n');
  } else {
    console.log('  ❌ FAIL\n');
  }

  console.log('Test 3: Invalidate cache after delete');
  cache.invalidate('play_url_clip1');
  console.log(`  Cache invalidated`);
  const result3 = await getPlayUrlA(cache, db, { clipId: 'clip1', teamId: 'team1' });
  console.log(`  Result: ${result3.success}, URL: ${result3.url}`);
  console.log(`  DB queries so far: ${db.queryCount}`);
  if (result3.success && db.queryCount === 2) {
    console.log('  ✅ PASS (cache invalidated, new query executed)\n');
  } else {
    console.log('  ❌ FAIL\n');
  }

  console.log('Test 4: Missing clip returns NOT_FOUND');
  const result4 = await getPlayUrlA(cache, db, { clipId: 'missing', teamId: 'team1' });
  console.log(`  Result: success=${result4.success}, errCode=${result4.errCode}`);
  if (!result4.success && result4.errCode === ERR.NOT_FOUND) {
    console.log('  ✅ PASS\n');
  } else {
    console.log('  ❌ FAIL\n');
  }

  console.log('=== Fix A Test Complete ===');
  console.log(`Total DB queries: ${db.queryCount}`);
  console.log('Expected: 3 (first clip1, second invalidation+clip1, third missing clip)');
}

runA_Test().catch(console.error);
