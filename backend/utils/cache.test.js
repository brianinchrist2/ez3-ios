const SimpleCache = require('./cache');

describe('SimpleCache — Concurrent In-Flight Deduplication (C-1)', () => {
  test('concurrent requests to same key should deduplicate in-flight fetches', async () => {
    const cache = new SimpleCache(60000); // 1 minute TTL
    let fetchCount = 0;

    const fetcher = async () => {
      fetchCount++;
      // Simulate async work (database query)
      await new Promise(resolve => setTimeout(resolve, 50));
      return { value: 'test', timestamp: Date.now() };
    };

    // Two concurrent requests to the same key (cache miss)
    // Both arrive before the first one completes
    const key = 'concurrent_test';
    const promises = [
      cache.get(key, fetcher),
      cache.get(key, fetcher)
    ];

    const results = await Promise.all(promises);

    // Expected: fetcher called only once (deduplicated)
    // Actual before fix: fetcher called twice (race condition)
    expect(fetchCount).toBe(1);
    expect(results[0]).toEqual(results[1]);
    expect(results[0].value).toBe('test');
  });

  test('concurrent requests to different keys should both fetch', async () => {
    const cache = new SimpleCache(60000);
    let fetchCount = 0;

    const fetcher = async (key) => {
      fetchCount++;
      await new Promise(resolve => setTimeout(resolve, 30));
      return { value: key };
    };

    const promises = [
      cache.get('key1', () => fetcher('key1')),
      cache.get('key2', () => fetcher('key2'))
    ];

    const results = await Promise.all(promises);

    expect(fetchCount).toBe(2); // Both should fetch
    expect(results[0].value).toBe('key1');
    expect(results[1].value).toBe('key2');
  });

  test('second request after first completes should hit cache', async () => {
    const cache = new SimpleCache(60000);
    let fetchCount = 0;

    const fetcher = async () => {
      fetchCount++;
      return { value: 'cached' };
    };

    const key = 'test_key';
    await cache.get(key, fetcher);
    expect(fetchCount).toBe(1);

    // Second request hits cache
    await cache.get(key, fetcher);
    expect(fetchCount).toBe(1); // Should not increment
  });

  test('failed fetcher should not be cached and allow retry', async () => {
    const cache = new SimpleCache(60000);
    let attemptCount = 0;

    const fetcher = async () => {
      attemptCount++;
      if (attemptCount === 1) {
        throw new Error('First attempt fails');
      }
      return { value: 'success' };
    };

    const key = 'retry_test';

    // First attempt fails
    try {
      await cache.get(key, fetcher);
    } catch (e) {
      expect(e.message).toBe('First attempt fails');
    }

    // Check that nothing was cached on failure
    expect(attemptCount).toBe(1);

    // Second attempt should retry and succeed
    const result = await cache.get(key, fetcher);
    expect(result.value).toBe('success');
    expect(attemptCount).toBe(2);
  });
});
