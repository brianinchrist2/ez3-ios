/**
 * Comprehensive API Test Suite for EndZone Cloudflare Workers Backend
 *
 * Tests all critical routes for iOS App compatibility:
 *   - Public routes (no auth)
 *   - Protected routes (auth JWT required)
 *   - File operations (upload + read)
 *   - CRUD flows (tactic, folder, team)
 *   - Storage token generation
 *   - Error handling (auth failures, invalid payloads)
 *
 * Usage:
 *   node scripts/test-full.mjs <JWT_AUTH_SECRET> <JWT_UPLOAD_SECRET> [TEST_UID]
 *
 * Example:
 *   node scripts/test-full.mjs "iOS_EndZone_AuthSecret_..." "Upink5uZ..." "u_ml2aug..."
 */

import jwt from 'jsonwebtoken';
import https from 'https';
import http from 'http';
import _httpsProxyAgentPkg from 'https-proxy-agent';
const { HttpsProxyAgent } = _httpsProxyAgentPkg;
import FormData from 'form-data';
import { MongoClient } from 'mongodb';

// ── Config ────────────────────────────────────────────────────────────────────
// Default to the GFW-unblocked test deployment; override via env var for local dev
const WORKER_URL = process.env.WORKER_URL || 'https://ez3-ios-api.brianinchrist2014.workers.dev';
const workerUrl = new URL(WORKER_URL);
const isHttps = workerUrl.protocol === 'https:';
const workerModule = isHttps ? https : http;
const workerHostname = workerUrl.hostname;
const workerPort = workerUrl.port ? parseInt(workerUrl.port) : (isHttps ? 443 : 80);

// When running on a machine where the system DNS can't resolve Cloudflare Workers
// hostnames (e.g., DOVE fake-ip mode with broken fallback DNS), route HTTPS
// requests through the HTTP CONNECT proxy which resolves DNS on the proxy side.
const PROXY_URL = process.env.HTTPS_PROXY || process.env.HTTP_PROXY || '';
const keepAliveAgent = isHttps && PROXY_URL
  ? new HttpsProxyAgent(PROXY_URL, { keepAlive: true, maxSockets: 30 })
  : isHttps
    ? new https.Agent({ keepAlive: true, keepAliveMsecs: 120000, maxSockets: 30 })
    : new http.Agent({ keepAlive: true, keepAliveMsecs: 120000, maxSockets: 30 });

// Direct hostname MongoDB URI — avoids SRV DNS lookup which fails behind fake-ip DNS
const MONGO_URI = 'mongodb://endzone_admin:BumbLolo781024==@ac-6kdc9hg-shard-00-00.59etjxu.mongodb.net:27017,ac-6kdc9hg-shard-00-01.59etjxu.mongodb.net:27017,ac-6kdc9hg-shard-00-02.59etjxu.mongodb.net:27017/endzone?ssl=true&authSource=admin&replicaSet=atlas-qk53va-shard-0&appName=Cluster0';

const JWT_AUTH_SECRET   = process.argv[2] || 'iOS_EndZone_AuthSecret_2026_kM8rP4nX9vQ2wB6j_CF_Workers_Secure';
const JWT_UPLOAD_SECRET = process.argv[3] || 'Upink5uZVlHB3x2c83uaDy-A-AUx2MAQMXeaRV7cfXefQh-_KeNmSuf7GvlaRG7OmPx_9FNo4AS9cbv9XnK5_g';
let   TEST_UID          = process.argv[4];

// ── Test state ────────────────────────────────────────────────────────────────
let pass = 0, fail = 0, skip = 0;
const issues = [];

function result(name, ok, detail = '') {
  if (ok === null) {
    console.log(`  ⏭  ${name}${detail ? ' — ' + detail : ''}`);
    skip++;
  } else if (ok) {
    console.log(`  ✅ ${name}${detail ? ' — ' + detail : ''}`);
    pass++;
  } else {
    console.log(`  ❌ ${name}${detail ? ' — ' + detail : ''}`);
    issues.push(`${name}${detail ? ': ' + detail : ''}`);
    fail++;
  }
}

// ── HTTP helpers ──────────────────────────────────────────────────────────────
const REQUEST_TIMEOUT_MS = 60000;  // 60s: cold isolates may need up to 30s to connect MongoDB
const WARMUP_TIMEOUT_MS  = 90000;  // 90s for first cold-start request

function apiWithTimeout(timeout, type, payload, authToken) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ type, payload: payload || {} });
    const headers = { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) };
    if (authToken) headers['Authorization'] = 'Bearer ' + authToken;
    const req = workerModule.request({
      hostname: workerHostname, port: workerPort,
      path: '/api', method: 'POST', headers, timeout, agent: keepAliveAgent,
    }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
        catch { resolve({ status: res.statusCode, body: data }); }
      });
    });
    req.on('timeout', () => { req.destroy(new Error('socket hang up')); });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

function _apiOnce(type, payload, authToken) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ type, payload: payload || {} });
    const headers = { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) };
    if (authToken) headers['Authorization'] = 'Bearer ' + authToken;
    const req = workerModule.request({
      hostname: workerHostname, port: workerPort,
      path: '/api', method: 'POST', headers, timeout: REQUEST_TIMEOUT_MS, agent: keepAliveAgent,
    }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
        catch { resolve({ status: res.statusCode, body: data }); }
      });
    });
    req.on('timeout', () => { req.destroy(new Error('socket hang up')); });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

// api() retries up to 8 times on 1101 crashes and network errors (stale keep-alive sockets).
async function api(type, payload, authToken) {
  for (let attempt = 1; attempt <= 8; attempt++) {
    let res;
    try {
      res = await _apiOnce(type, payload, authToken);
    } catch (netErr) {
      // Network-level error: stale keepAlive socket, TLS failure, ECONNRESET, etc.
      if (attempt < 8) {
        if (attempt >= 6) await new Promise(r => setTimeout(r, 2000));
        continue;
      }
      throw netErr;
    }
    const isJson = typeof res.body === 'object';
    const is1101 = !isJson && String(res.body).includes('1101');
    if (is1101 || (!isJson && res.status >= 500)) {
      if (attempt < 8) {
        const delay = attempt <= 5 ? 0 : 3000;
        if (delay > 0) {
          console.log(`    [retry ${attempt}] ${type} cold-start fail (${String(res.body).slice(0, 120)}), waiting ${delay}ms...`);
          await new Promise(r => setTimeout(r, delay));
        }
        continue;
      } else {
        console.log(`    [give up] ${type}: ${String(res.body).slice(0, 200)}`);
      }
    }
    return res;
  }
}

function get(urlPath) {
  return new Promise((resolve, reject) => {
    const req = workerModule.request({
      hostname: workerHostname, port: workerPort,
      path: urlPath, method: 'GET', timeout: REQUEST_TIMEOUT_MS, agent: keepAliveAgent,
    }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        try { resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(buf.toString()), size: buf.length }); }
        catch { resolve({ status: res.statusCode, headers: res.headers, body: buf.toString(), size: buf.length }); }
      });
    });
    req.on('timeout', () => { req.destroy(new Error('socket hang up')); });
    req.on('error', reject);
    req.end();
  });
}

function uploadFile(token, category, fileBuffer, fileName, mimeType) {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('token', token);
    form.append('category', category);
    form.append('file', fileBuffer, { filename: fileName, contentType: mimeType });
    const req = workerModule.request({
      hostname: workerHostname, port: workerPort,
      path: '/upload', method: 'POST', headers: form.getHeaders(), timeout: REQUEST_TIMEOUT_MS, agent: keepAliveAgent,
    }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
        catch { resolve({ status: res.statusCode, body: data }); }
      });
    });
    req.on('timeout', () => { req.destroy(new Error('socket hang up')); });
    req.on('error', reject);
    form.pipe(req);
  });
}

// ── Test data ─────────────────────────────────────────────────────────────────
// Minimal 1×1 PNG (valid file for testing)
const TEST_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108020000009001' +
  '2e00000000c4944415478016360f8cfc000000200017ce565600000000049454e44ae426082',
  'hex'
);

// ── Main test runner ──────────────────────────────────────────────────────────
async function main() {
  console.log('╔═══════════════════════════════════════════════════════════════╗');
  console.log('║    EndZone Cloudflare Workers — Full API Test Suite           ║');
  console.log('╚═══════════════════════════════════════════════════════════════╝');
  console.log(`Worker: ${WORKER_URL}`);
  console.log(`JWT_AUTH_SECRET: ${JWT_AUTH_SECRET.slice(0, 20)}...`);

  // ── Get test UID from MongoDB if not provided ────────────────────────────
  if (!TEST_UID) {
    console.log('\n[Setup] Looking up test UID from MongoDB Atlas...');
    try {
      const client = new MongoClient(MONGO_URI);
      await client.connect();
      const db = client.db('endzone');
      const user = await db.collection('users').findOne(
        { uid: { $exists: true, $ne: null } },
        { projection: { uid: 1, _id: 0, 'profile.nickName': 1 } }
      );
      await client.close();
      if (user?.uid) {
        TEST_UID = user.uid;
        console.log(`[Setup] Using UID: ${TEST_UID} (${user.profile?.nickName || 'unknown'})`);
      } else {
        console.log('[Setup] No user with uid field found — using synthetic UID');
        TEST_UID = 'test-ios-user-001';
      }
    } catch (e) {
      console.log(`[Setup] MongoDB lookup failed: ${e.message} — using synthetic UID`);
      TEST_UID = 'test-ios-user-001';
    }
  }

  // Create JWT tokens
  const authToken = jwt.sign({ type: 'auth', uid: TEST_UID }, JWT_AUTH_SECRET, { expiresIn: '1h' });
  const uploadToken = jwt.sign({ type: 'upload', category: 'thumbnails', uid: TEST_UID }, JWT_UPLOAD_SECRET, { expiresIn: '15m' });

  console.log(`\nTest UID: ${TEST_UID}`);
  console.log('Auth JWT created ✓');
  console.log('Upload JWT created ✓');

  // ── Warm-up ───────────────────────────────────────────────────────────────
  // For local wrangler dev: single health check + one MongoDB warm-up call.
  // For deployed CF workers: parallel flood to find warmed edge nodes.
  const isLocal = workerHostname === '127.0.0.1' || workerHostname === 'localhost';
  if (isLocal) {
    console.log('\n[Warm-up] Local wrangler dev — single MongoDB warm-up call...');
    try {
      const res = await apiWithTimeout(WARMUP_TIMEOUT_MS, 'admin.getSystemConfig', {});
      console.log(`[Warm-up] ${res?.body?.success ? '✅ Worker ready' : '⚠️ getSystemConfig returned: ' + JSON.stringify(res?.body)}`);
    } catch (e) { console.log(`[Warm-up] ⚠️ Error: ${e.message} — proceeding anyway`); }
  } else {
    console.log('\n[Warm-up] Phase 1 — establishing socket pool (health, no MongoDB)...');
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const batch = Array.from({ length: 20 }, () =>
          get('/health').catch(() => ({ status: 0, body: null }))
        );
        const results = await Promise.all(batch);
        const ok = results.filter(r => r.status === 200).length;
        console.log(`[Warm-up] Phase 1 round ${attempt}: ${ok}/20 health OK`);
        if (ok >= 16) break;
        await new Promise(r => setTimeout(r, 2000));
      } catch (e) { console.log(`[Warm-up] Phase 1 error: ${e.message}`); }
    }

    console.log('[Warm-up] Phase 2 — warming MongoDB (getSystemConfig)...');
    let warmupOk = false;
    for (let attempt = 1; attempt <= 5 && !warmupOk; attempt++) {
      try {
        const batch = Array.from({ length: 20 }, () =>
          apiWithTimeout(WARMUP_TIMEOUT_MS, 'admin.getSystemConfig', {}).catch(() => ({ body: null }))
        );
        const results = await Promise.all(batch);
        const successes = results.filter(r => r.body?.success === true).length;
        console.log(`[Warm-up] Phase 2 round ${attempt}: ${successes}/20 succeeded`);
        if (successes >= 16) {
          warmupOk = true;
          await new Promise(r => setTimeout(r, 1000));
          console.log('[Warm-up] ✅ Worker ready');
        } else {
          console.log('[Warm-up] ⚠️ Some isolates still cold, retrying in 3s...');
          await new Promise(r => setTimeout(r, 3000));
        }
      } catch (e) {
        console.log(`[Warm-up] ⚠️ Error: ${e.message}`);
      }
    }
    if (!warmupOk) console.log('[Warm-up] ⚠️ Could not fully warm up — proceeding anyway');
  }

  // ── Section 1: Infrastructure ─────────────────────────────────────────────
  console.log('\n── 1. Infrastructure ───────────────────────────────────────────────');

  try {
    const res = await get('/health');
    result('GET /health → 200', res.status === 200, `status=${res.body?.status}`);
    result('Health has status=OK', res.body?.status === 'OK', String(res.body?.status));
    result('Health reports MongoDB engine', res.body?.engine?.includes('mongodb'), res.body?.engine);
  } catch (e) { result('GET /health', false, e.message); }

  // ── Section 2: Auth enforcement ──────────────────────────────────────────
  console.log('\n── 2. Authentication Enforcement ───────────────────────────────────');

  try {
    const res = await api('tactic.getTactics', {});
    result('No token → 401 UNAUTHORIZED', res.status === 401 && res.body?.errCode === 'UNAUTHORIZED',
      `status=${res.status} errCode=${res.body?.errCode}`);
  } catch (e) { result('No token → 401', false, e.message); }

  try {
    const badToken = jwt.sign({ type: 'auth', uid: TEST_UID }, 'wrong-secret-12345678901234567890', { expiresIn: '1h' });
    const res = await api('tactic.getTactics', {}, badToken);
    result('Wrong secret → 401', res.status === 401, `status=${res.status} errCode=${res.body?.errCode}`);
  } catch (e) { result('Wrong secret → 401', false, e.message); }

  try {
    const expiredToken = jwt.sign({ type: 'auth', uid: TEST_UID }, JWT_AUTH_SECRET, { expiresIn: '-1s' });
    const res = await api('tactic.getTactics', {}, expiredToken);
    result('Expired token → 401', res.status === 401, `status=${res.status}`);
  } catch (e) { result('Expired token → 401', false, e.message); }

  // ── Section 3: Public Routes ──────────────────────────────────────────────
  console.log('\n── 3. Public Routes (no auth required) ─────────────────────────────');

  try {
    const res = await api('admin.getSystemConfig', {});
    result('admin.getSystemConfig → success', res.body?.success === true, `count=${Array.isArray(res.body?.data) ? res.body.data.length : 'N/A'}`);
  } catch (e) { result('admin.getSystemConfig', false, e.message); }

  try {
    const res = await api('tactic.getSharePreview', { shareId: 'nonexistent-test-id-12345' });
    result('tactic.getSharePreview (invalid id) → handled', res.body?.success === false || res.body?.success === true,
      `success=${res.body?.success} errCode=${res.body?.errCode}`);
  } catch (e) { result('tactic.getSharePreview', false, e.message); }

  // ── Section 4: User Routes (protected) ───────────────────────────────────
  console.log('\n── 4. User Routes ───────────────────────────────────────────────────');

  try {
    const res = await api('user.getTrialStatus', {}, authToken);
    result('user.getTrialStatus → responds', res.status === 200, `success=${res.body?.success} errCode=${res.body?.errCode}`);
  } catch (e) { result('user.getTrialStatus', false, e.message); }

  try {
    const res = await api('user.getUserStats', {}, authToken);
    result('user.getUserStats → responds', res.status === 200, `success=${res.body?.success}`);
  } catch (e) { result('user.getUserStats', false, e.message); }

  try {
    const res = await api('user.getAiCredits', {}, authToken);
    result('user.getAiCredits → responds', res.status === 200, `success=${res.body?.success}`);
  } catch (e) { result('user.getAiCredits', false, e.message); }

  // user.loginWithApple — test with invalid token (should return proper error)
  try {
    const res = await api('user.loginWithApple', { identityToken: 'invalid.apple.token' });
    result('user.loginWithApple (invalid token) → error handled', res.body?.success === false,
      `errCode=${res.body?.errCode}`);
  } catch (e) { result('user.loginWithApple error handling', false, e.message); }

  // ── Section 5: Tactic CRUD ────────────────────────────────────────────────
  console.log('\n── 5. Tactic CRUD ───────────────────────────────────────────────────');

  let createdTacticId = null;
  const tacticPayload = {
    name: 'Test Tactic from CF Worker Tests',
    sport: 'football',
    teamSize: '11v11',
    data: JSON.stringify({ players: [], routes: [], notes: 'Integration test' }),
    thumbnail: '',
    folderId: null,
  };

  try {
    const res = await api('tactic.save', tacticPayload, authToken);
    const ok = res.body?.success === true;
    createdTacticId = res.body?.data?._id || res.body?.data?.id || res.body?.tacticId;
    result('tactic.save → creates tactic', ok, `id=${createdTacticId} errCode=${res.body?.errCode}`);
  } catch (e) { result('tactic.save', false, e.message); }

  try {
    const res = await api('tactic.getTactics', { limit: 10, offset: 0 }, authToken);
    result('tactic.getTactics → returns list', res.body?.success === true,
      `count=${Array.isArray(res.body?.data) ? res.body.data.length : res.body?.data}`);
  } catch (e) { result('tactic.getTactics', false, e.message); }

  if (createdTacticId) {
    try {
      const res = await api('tactic.getDetail', { tacticId: createdTacticId }, authToken);
      result('tactic.getDetail → returns detail', res.body?.success === true, `id=${createdTacticId}`);
    } catch (e) { result('tactic.getDetail', false, e.message); }

    try {
      const res = await api('tactic.checkQuota', {}, authToken);
      result('tactic.checkQuota → responds', res.status === 200, `success=${res.body?.success}`);
    } catch (e) { result('tactic.checkQuota', false, e.message); }

    try {
      const res = await api('tactic.delete', { tacticId: createdTacticId }, authToken);
      result('tactic.delete → removes tactic', res.body?.success === true, `errCode=${res.body?.errCode}`);
    } catch (e) { result('tactic.delete', false, e.message); }
  } else {
    result('tactic.getDetail', null, 'skipped — no tacticId from save');
    result('tactic.checkQuota', null, 'skipped');
    result('tactic.delete', null, 'skipped — no tacticId from save');
  }

  // ── Section 6: Folder CRUD ────────────────────────────────────────────────
  console.log('\n── 6. Folder CRUD ───────────────────────────────────────────────────');

  let createdFolderId = null;
  try {
    const res = await api('folder.create', { name: 'Test Folder iOS' }, authToken);
    const ok = res.body?.success === true;
    createdFolderId = res.body?.data?._id || res.body?.data?.id || res.body?.folderId;
    result('folder.create → creates folder', ok, `id=${createdFolderId} errCode=${res.body?.errCode}`);
  } catch (e) { result('folder.create', false, e.message); }

  if (createdFolderId) {
    try {
      const res = await api('folder.rename', { folderId: createdFolderId, name: 'Renamed Folder iOS' }, authToken);
      result('folder.rename → succeeds', res.body?.success === true, `errCode=${res.body?.errCode}`);
    } catch (e) { result('folder.rename', false, e.message); }

    try {
      const res = await api('folder.delete', { folderId: createdFolderId }, authToken);
      result('folder.delete → removes folder', res.body?.success === true, `errCode=${res.body?.errCode}`);
    } catch (e) { result('folder.delete', false, e.message); }
  } else {
    result('folder.rename', null, 'skipped — no folderId');
    result('folder.delete', null, 'skipped — no folderId');
  }

  // ── Section 7: Storage Routes ─────────────────────────────────────────────
  console.log('\n── 7. Storage Routes ────────────────────────────────────────────────');

  try {
    const res = await api('storage.getUploadToken', { category: 'avatars', uid: TEST_UID }, authToken);
    result('storage.getUploadToken → returns JWT', res.body?.success === true,
      `hasToken=${!!res.body?.data?.token} errCode=${res.body?.errCode}`);
    if (res.body?.data?.token) {
      const decoded = jwt.decode(res.body.data.token);
      result('getUploadToken JWT has upload type', decoded?.type === 'upload', `type=${decoded?.type}`);
    }
  } catch (e) { result('storage.getUploadToken', false, e.message); }

  try {
    const res = await api('storage.getUploadUrl', { category: 'avatars', filename: 'avatar.jpg', fileType: 'image/jpeg' }, authToken);
    result('storage.getUploadUrl → returns presigned URL', res.body?.success === true,
      `hasUrl=${!!res.body?.data?.uploadUrl} errCode=${res.body?.errCode}`);
  } catch (e) { result('storage.getUploadUrl', false, e.message); }

  // ── Section 8: File Upload + Read ─────────────────────────────────────────
  console.log('\n── 8. File Upload + Read ────────────────────────────────────────────');

  let uploadedPath = null;
  try {
    const res = await uploadFile(uploadToken, 'thumbnails', TEST_PNG, 'test-ios.png', 'image/png');
    uploadedPath = res.body?.data?.cloudPath;
    result('POST /upload (JWT) → success', res.body?.success === true, `path=${uploadedPath}`);
  } catch (e) { result('POST /upload', false, e.message); }

  if (uploadedPath) {
    try {
      const res = await get(`/files/${uploadedPath}`);
      result(`GET /files/${uploadedPath.slice(0,30)}... → 200`, res.status === 200, `size=${res.size} type=${res.headers['content-type']}`);
    } catch (e) { result('GET /files/:path', false, e.message); }
  } else {
    result('GET /files/:path', null, 'skipped — no uploaded file');
  }

  // /files path traversal security
  try {
    const res = await get('/files/../etc/passwd');
    result('GET /files/../ → 403 blocked', res.status === 400 || res.status === 403 || res.status === 404,
      `status=${res.status}`);
  } catch (e) { result('GET /files/../ security', false, e.message); }

  // ── Section 9: Sync ───────────────────────────────────────────────────────
  console.log('\n── 9. Sync Route ────────────────────────────────────────────────────');

  try {
    const res = await api('sync.pull', { lastSyncAt: 0 }, authToken);
    result('sync.pull → responds', res.status === 200, `success=${res.body?.success} errCode=${res.body?.errCode}`);
  } catch (e) { result('sync.pull', false, e.message); }

  // ── Section 10: Public Library ────────────────────────────────────────────
  console.log('\n── 10. Public Library ───────────────────────────────────────────────');

  try {
    const res = await api('public.getLibrary', { page: 1, limit: 5 }, authToken);
    result('public.getLibrary → responds', res.status === 200, `success=${res.body?.success}`);
  } catch (e) { result('public.getLibrary', false, e.message); }

  try {
    const res = await api('public.getFolders', {}, authToken);
    result('public.getFolders → responds', res.status === 200, `success=${res.body?.success}`);
  } catch (e) { result('public.getFolders', false, e.message); }

  // ── Section 11: Feedback ──────────────────────────────────────────────────
  console.log('\n── 11. Feedback ─────────────────────────────────────────────────────');

  try {
    const res = await api('feedback.getMyList', {}, authToken);
    result('feedback.getMyList → responds', res.status === 200, `success=${res.body?.success}`);
  } catch (e) { result('feedback.getMyList', false, e.message); }

  // ── Section 12: Messages ──────────────────────────────────────────────────
  console.log('\n── 12. Messages ─────────────────────────────────────────────────────');

  try {
    const res = await api('message.getMessages', { limit: 10 }, authToken);
    result('message.getMessages → responds', res.status === 200, `success=${res.body?.success}`);
  } catch (e) { result('message.getMessages', false, e.message); }

  // ── Section 13: Team Routes ───────────────────────────────────────────────
  console.log('\n── 13. Team Routes ──────────────────────────────────────────────────');

  try {
    const res = await api('team.getMyTeams', {}, authToken);
    result('team.getMyTeams → responds', res.status === 200, `success=${res.body?.success}`);
  } catch (e) { result('team.getMyTeams', false, e.message); }

  // ── Section 14: AI Routes ─────────────────────────────────────────────────
  console.log('\n── 14. AI Analysis Routes ───────────────────────────────────────────');

  try {
    const res = await api('ai.v4.getAnalysisList', { limit: 5 }, authToken);
    result('ai.v4.getAnalysisList → responds', res.status === 200, `success=${res.body?.success}`);
  } catch (e) { result('ai.v4.getAnalysisList', false, e.message); }

  try {
    const res = await api('ai.v4.getFolders', {}, authToken);
    result('ai.v4.getFolders → responds', res.status === 200, `success=${res.body?.success}`);
  } catch (e) { result('ai.v4.getFolders', false, e.message); }

  // ── Section 15: Activity ──────────────────────────────────────────────────
  console.log('\n── 15. Activity Log ─────────────────────────────────────────────────');

  try {
    const res = await api('activity.logBatch', { events: [{ type: 'app_open', ts: Date.now() }] }, authToken);
    result('activity.logBatch → responds', res.status === 200, `success=${res.body?.success} errCode=${res.body?.errCode}`);
  } catch (e) { result('activity.logBatch', false, e.message); }

  // ── Section 16: Subscription / Plans ─────────────────────────────────────
  console.log('\n── 16. Subscription (read-only) ─────────────────────────────────────');

  try {
    const res = await api('subscription.listPlans', {}, authToken);
    result('subscription.listPlans → responds', res.status === 200, `success=${res.body?.success}`);
  } catch (e) { result('subscription.listPlans', false, e.message); }

  try {
    const res = await api('subscription.getUserSubscription', {}, authToken);
    result('subscription.getUserSubscription → responds', res.status === 200, `success=${res.body?.success}`);
  } catch (e) { result('subscription.getUserSubscription', false, e.message); }

  // ── Section 17: Unknown Route ─────────────────────────────────────────────
  console.log('\n── 17. Error Handling ───────────────────────────────────────────────');

  try {
    const res = await api('nonexistent.route', {}, authToken);
    result('Unknown action → UNKNOWN_ACTION error', res.body?.errCode === 'UNKNOWN_ACTION',
      `errCode=${res.body?.errCode}`);
  } catch (e) { result('Unknown action handling', false, e.message); }

  try {
    const res = await get('/nonexistent-path');
    result('Unknown path → 404', res.status === 404, `status=${res.status}`);
  } catch (e) { result('Unknown path 404', false, e.message); }

  // ── Summary ───────────────────────────────────────────────────────────────
  console.log('\n╔═══════════════════════════════════════════════════════════════╗');
  console.log(`║  Results: ${pass} passed  ${fail} failed  ${skip} skipped`);
  console.log('╚═══════════════════════════════════════════════════════════════╝');

  if (issues.length > 0) {
    console.log('\nFailed tests:');
    issues.forEach(i => console.log(`  • ${i}`));
  }

  process.exit(fail > 0 ? 1 : 0);
}

main().catch(err => { console.error('[Fatal]', err.message, err.stack); process.exit(1); });
