/**
 * File Name: r2-adapter.js
 * Logic: Cloudflare R2 Storage Adapter (S3 Compatible)
 * Version: v 3.0.0
 * Description: Unified interface for R2 uploads and CDN URL resolution.
 *              S3Client and config are lazy-initialized on first use to avoid
 *              triggering fs.readFile at module load time (which crashes CF Workers).
 */
const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, HeadObjectCommand } = require("@aws-sdk/client-s3");

let _s3Client = null;
let _config = null;

function getConfig() {
  if (_config) return _config;
  const required = ['R2_ENDPOINT', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'R2_PUBLIC_URL'];
  const missing = required.filter(k => !process.env[k]);
  if (missing.length > 0) {
    throw new Error(`[R2] Missing required environment variables: ${missing.join(', ')}`);
  }
  _config = {
    region: 'us-east-1',
    endpoint: process.env.R2_ENDPOINT.trim(),
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID.trim(),
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY.trim(),
    },
    bucket: process.env.R2_BUCKET.trim(),
    publicUrl: process.env.R2_PUBLIC_URL.trim(),
  };
  return _config;
}

function getS3Client() {
  if (_s3Client) return _s3Client;
  const cfg = getConfig();
  _s3Client = new S3Client({
    region: cfg.region,
    endpoint: cfg.endpoint,
    // Async provider bypasses the SDK credential chain (avoids fs.readFile in CF Workers)
    credentials: async () => ({
      accessKeyId: process.env.R2_ACCESS_KEY_ID.trim(),
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY.trim(),
    }),
    forcePathStyle: true,
  });
  return _s3Client;
}

// Lazy config proxy for callers that read config.publicUrl etc.
const config = new Proxy({}, {
  get(_, key) { return getConfig()[key]; }
});

async function uploadToR2(body, cloudPath, contentType = 'application/octet-stream') {
  const r2Start = Date.now();
  try {
    await getS3Client().send(new PutObjectCommand({
      Bucket: getConfig().bucket,
      Key: cloudPath,
      Body: body,
      ContentType: contentType,
      CacheControl: 'max-age=31536000',
    }));
    console.log(`[R2] uploadToR2 SUCCESS | key=${cloudPath} | elapsed=${Date.now() - r2Start}ms`);
    return { success: true, url: `${getConfig().publicUrl}/${cloudPath}` };
  } catch (err) {
    console.error(`[R2] uploadToR2 FAIL | key=${cloudPath} | elapsed=${Date.now() - r2Start}ms | msg=${err.message}`);
    throw err;
  }
}

async function deleteFromR2(cloudPath) {
  try {
    await getS3Client().send(new DeleteObjectCommand({ Bucket: getConfig().bucket, Key: cloudPath }));
    return { success: true };
  } catch (err) {
    console.error(`[R2_DELETE] Failed: ${err.message}`);
    return { success: false, errMsg: err.message };
  }
}

function getR2Url(cloudPath) {
  if (!cloudPath) return '';
  if (cloudPath.startsWith('http')) return cloudPath;
  return `${getConfig().publicUrl}/${cloudPath.replace(/^\/+/, '')}`;
}

async function downloadFromR2(cloudPath) {
  const response = await getS3Client().send(new GetObjectCommand({ Bucket: getConfig().bucket, Key: cloudPath }));
  const chunks = [];
  for await (const chunk of response.Body) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

async function fileExistsInR2(cloudPath) {
  try {
    await getS3Client().send(new HeadObjectCommand({ Bucket: getConfig().bucket, Key: cloudPath }));
    return true;
  } catch (err) {
    if (err.name === 'NotFound' || err.$metadata?.httpStatusCode === 404) return false;
    console.warn(`[R2] fileExistsInR2 error | key=${cloudPath} | msg=${err.message}`);
    return false;
  }
}

module.exports = { uploadToR2, downloadFromR2, deleteFromR2, getR2Url, fileExistsInR2, config };
