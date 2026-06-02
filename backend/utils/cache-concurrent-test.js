// Manual test to verify concurrent race condition in SimpleCache (RED phase of TDD)
const SimpleCache = require('./cache');

async function testConcurrentRaceCondition() {
  console.log('=== Test: Concurrent requests to same key should deduplicate ===\n');

  const cache = new SimpleCache(60000);
  let fetchCount = 0;

  const fetcher = async () => {
    fetchCount++;
    console.log(`  Fetcher called (count: ${fetchCount})`);
    // Simulate async work
    await new Promise(resolve => setTimeout(resolve, 100));
    return { value: 'test_result', timestamp: Date.now() };
  };

  // Two concurrent requests to the same key (cache miss)
  const key = 'concurrent_test';
  console.log(`Issuing two concurrent cache.get('${key}') calls...\n`);

  const startTime = Date.now();
  const promises = [
    cache.get(key, fetcher),
    cache.get(key, fetcher)
  ];

  const results = await Promise.all(promises);
  const elapsed = Date.now() - startTime;

  console.log(`\nResults:
  - Fetcher was called ${fetchCount} time(s)
  - Time elapsed: ${elapsed}ms
  - Result 1: ${JSON.stringify(results[0])}
  - Result 2: ${JSON.stringify(results[1])}
  - Results equal: ${JSON.stringify(results[0]) === JSON.stringify(results[1])}\n`);

  if (fetchCount === 1) {
    console.log('✅ PASS: Concurrent requests were deduplicated (fetcher called once)');
  } else {
    console.log(`❌ FAIL: Concurrent race condition detected (fetcher called ${fetchCount} times instead of 1)`);
    console.log('This is the bug we need to fix in C-1');
  }
}

testConcurrentRaceCondition().catch(console.error);
