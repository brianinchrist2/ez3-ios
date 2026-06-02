/**
 * Phase 1 Gate Tests — Gates 4 & 5
 *
 * Gate 4: POST /upload (real image → R2 URL)
 * Gate 5: GET /files/:path (returns uploaded file)
 *
 * Usage:
 *   node scripts/test-gates.mjs [JWT_UPLOAD_SECRET]
 *
 *   If JWT_UPLOAD_SECRET is not provided, Gate 4 uses a direct R2 upload as fallback
 *   to prove the R2 read path works, then tests Gate 5.
 */

import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import jwt from 'jsonwebtoken';
import https from 'https';
import http from 'http';
import FormData from 'form-data';

// ── Config ────────────────────────────────────────────────────────────────────
const WORKER_URL = 'https://endzone-api.brianinchrist2014.workers.dev';

const R2_CONFIG = {
  endpoint: 'https://6e9339b83107a6bc144c96454092da3d.r2.cloudflarestorage.com',
  accessKeyId: '22cb2e428b386d24feea9b573df7c0c6',
  secretAccessKey: 'a056c783100f61aba52af59c486b9ad820dda67af68131a43d8e11b5487a8dc4',
  bucket: 'endzone-assets',
  publicUrl: 'https://pub-ffb464277a1f44ffbd09b4be15a00d19.r2.dev',
};

const JWT_UPLOAD_SECRET = process.argv[2]; // optional: pass as CLI arg

// ── Minimal 1×1 JPEG for testing ─────────────────────────────────────────────
// Valid 1×1 px white JPEG — no external deps needed
const TEST_JPEG = Buffer.from(
  'ffd8ffe000104a46494600010100000100010000ffdb004300080606070605080707070909' +
  '0808090c140d0c0b0b0c1912130f141d1a1f1e1d1a1c1c20242e2720222c231c1c28372' +
  '9292024302b333e3e333b3b373b37373b373b37373b3b373b3bffdb004301090909090c0' +
  'b0c180d0d1832211c213232323232323232323232323232323232323232323232323232323' +
  '232323232323232323232323232323232ffc00011080001000103012200021101031101ffc' +
  '4001f0000010501010101010100000000000000000102030405060708090a0bffc40000110' +
  '002010203040304050504040000017d01020300041105122131410613516107227114328191' +
  'a1082342b1c11552d1f024336272829303ffc40001f0003010101010101010100000000000' +
  '00001020304050607080910ffc40000110101010101010001000000000000000102030405060' +
  '708090affd900',
  'hex'
);

// ── HTTP helpers ──────────────────────────────────────────────────────────────
function fetchJSON(url, opts = {}) {
  return new Promise((resolve, reject) => {
    const body = opts.body ? (typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body)) : undefined;
    const headers = {
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    };
    if (body) headers['Content-Length'] = Buffer.byteLength(body);

    const parsed = new URL(url);
    const req = https.request({
      hostname: parsed.hostname,
      path: parsed.pathname + parsed.search,
      method: opts.method || (body ? 'POST' : 'GET'),
      headers,
    }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
        catch { resolve({ status: res.statusCode, body: data }); }
      });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function uploadMultipart(url, fields, fileBuffer, fileName, mimeType) {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    form.append('file', fileBuffer, { filename: fileName, contentType: mimeType });

    const parsed = new URL(url);
    const req = https.request({
      hostname: parsed.hostname,
      path: parsed.pathname,
      method: 'POST',
      headers: form.getHeaders(),
    }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
        catch { resolve({ status: res.statusCode, body: data }); }
      });
    });
    req.on('error', reject);
    form.pipe(req);
  });
}

// ── R2 direct upload (bypasses Worker JWT, proves R2 write works) ─────────────
async function directUploadToR2(key, buffer, contentType) {
  const client = new S3Client({
    region: 'auto',
    endpoint: R2_CONFIG.endpoint,
    credentials: {
      accessKeyId: R2_CONFIG.accessKeyId,
      secretAccessKey: R2_CONFIG.secretAccessKey,
    },
    forcePathStyle: true,
  });
  await client.send(new PutObjectCommand({
    Bucket: R2_CONFIG.bucket,
    Key: key,
    Body: buffer,
    ContentType: contentType,
  }));
  return `${R2_CONFIG.publicUrl}/${key}`;
}

// ── Test runner ───────────────────────────────────────────────────────────────
let pass = 0, fail = 0;

function result(name, ok, detail = '') {
  if (ok) { console.log(`  ✅ ${name}${detail ? ' — ' + detail : ''}`); pass++; }
  else     { console.log(`  ❌ ${name}${detail ? ' — ' + detail : ''}`); fail++; }
}

async function runGate4_ViaWorker(uploadSecret) {
  console.log('\n── Gate 4A: POST /upload (Worker endpoint + JWT) ──────────────────────');
  if (!uploadSecret) {
    console.log('  ⚠  JWT_UPLOAD_SECRET not provided — skipping Worker /upload test');
    console.log('     Pass as: node scripts/test-gates.mjs <JWT_UPLOAD_SECRET>');
    return;
  }

  const token = jwt.sign({ type: 'upload', category: 'thumbnails', uid: 'test-gate4' }, uploadSecret, { expiresIn: '5m' });
  const res = await uploadMultipart(
    `${WORKER_URL}/upload`,
    { token, category: 'thumbnails' },
    TEST_JPEG, 'gate4-test.jpg', 'image/jpeg'
  );
  result('POST /upload returns success', res.body?.success === true, JSON.stringify(res.body));
  if (res.body?.success && res.body?.data?.cloudPath) {
    console.log(`     cloudPath: ${res.body.data.cloudPath}`);
    return res.body.data.cloudPath;
  }
}

async function runGate4_Direct() {
  console.log('\n── Gate 4B: Direct R2 upload (verify R2 write works) ──────────────────');
  const key = `thumbnails/gate5-test-${Date.now()}.jpg`;
  try {
    const pubUrl = await directUploadToR2(key, TEST_JPEG, 'image/jpeg');
    result('Direct R2 PutObject', true, key);
    return key;
  } catch (e) {
    result('Direct R2 PutObject', false, e.message);
    return null;
  }
}

async function runGate5(cloudPath) {
  console.log('\n── Gate 5: GET /files/:path (Worker reads from R2) ────────────────────');
  if (!cloudPath) {
    console.log('  ⚠  No cloudPath from Gate 4 — skipping');
    return;
  }
  const url = `${WORKER_URL}/files/${cloudPath}`;
  console.log(`     Fetching: ${url}`);

  const res = await new Promise((resolve, reject) => {
    https.get(url, (r) => {
      const chunks = [];
      r.on('data', c => chunks.push(c));
      r.on('end', () => resolve({ status: r.statusCode, headers: r.headers, size: Buffer.concat(chunks).length }));
    }).on('error', reject);
  });

  result('GET /files/:path returns 200', res.status === 200, `HTTP ${res.status}`);
  result('Response is image/jpeg', (res.headers['content-type'] || '').includes('image/jpeg'), res.headers['content-type']);
  result('Response has body content', res.size > 100, `${res.size} bytes`);
}

async function main() {
  console.log('=== Phase 1 Gate Tests ===');
  console.log(`Worker: ${WORKER_URL}`);
  console.log(`JWT_UPLOAD_SECRET: ${JWT_UPLOAD_SECRET ? '[provided]' : '[not provided]'}`);

  // Gate 4A: Worker /upload endpoint
  const workerPath = await runGate4_ViaWorker(JWT_UPLOAD_SECRET);

  // Gate 4B: Direct R2 upload (fallback — proves R2 write works independently)
  const directPath = await runGate4_Direct();

  // Gate 5: Worker GET /files/ — use whichever upload succeeded
  await runGate5(workerPath || directPath);

  console.log(`\n=== Results: ${pass} passed, ${fail} failed ===`);
  if (fail > 0) process.exit(1);
}

main().catch(err => { console.error(err); process.exit(1); });
