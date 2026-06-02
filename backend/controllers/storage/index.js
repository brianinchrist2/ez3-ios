/**
 * File Name: storage/index.js
 * Logic: Direct Cloudflare R2 Upload Pre-signing + Cloud Hosting Upload Token
 */
const { S3Client, PutObjectCommand } = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");
const jwt = require('jsonwebtoken');
const { getUid, safeError } = require('../../utils/helpers');
const { config } = require('../../utils/r2-adapter');

const ALLOWED_CATEGORIES = ['avatars', 'teams', 'thumbnails', 'ai_analysis_videos', 'feedbacks', 'tactic_scans'];

// Lazy S3Client: created on first presigned-URL request to avoid fs.readFile at module load.
let _s3Client = null;
function getS3Client() {
  if (!_s3Client) {
    _s3Client = new S3Client({
      region: config.region,
      endpoint: config.endpoint,
      // Async provider bypasses the SDK credential chain (avoids fs.readFile in CF Workers)
      credentials: async () => ({
        accessKeyId: process.env.R2_ACCESS_KEY_ID.trim(),
        secretAccessKey: process.env.R2_SECRET_ACCESS_KEY.trim(),
      }),
      forcePathStyle: true,
    });
  }
  return _s3Client;
}

const EXT_MIME_MAP = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
  gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
  mp4: 'video/mp4', mov: 'video/quicktime', pdf: 'application/pdf'
};

const getUploadUrl = async (event) => {
  const { fileName, category, uid: clientUid } = event; // category: 'avatars', 'ai_analysis_videos', 'teams', 'thumbnails'

  try {
    // [Fix] 优先使用前端传来的 uid（登录时已返回），避免新用户写入延迟问题
    let uid = clientUid;
    if (!uid) {
      uid = getUid();
    }
    if (!uid) return { success: false, errCode: 'UNAUTHORIZED' };

    const ext = (fileName || '').split('.').pop() || 'bin';
    const contentType = EXT_MIME_MAP[ext.toLowerCase()] || 'application/octet-stream';
    
    // Generate secure path: category/uid_timestamp_random.ext
    const securePath = `${category || 'temp'}/${Date.now()}-${Math.floor(Math.random() * 10000)}.${ext}`;

    const command = new PutObjectCommand({
      Bucket: config.bucket,
      Key: securePath,
      ContentType: contentType,
      CacheControl: 'max-age=31536000'
    });

    // URL valid for 15 minutes
    const signedUrl = await getSignedUrl(getS3Client(), command, { expiresIn: 900 });

    return { 
      success: true, 
      uploadUrl: signedUrl,
      cloudPath: securePath, // The relative path to save in DB (e.g. 'avatars/xxx.png')
      publicUrl: `${config.publicUrl}/${securePath}`
    };
  } catch (e) {
    return safeError('getUploadUrl', e);
  }
};

const getUploadToken = async (event) => {
  const { category = 'avatars', targetPath } = event;

  try {
    const secret = process.env.JWT_UPLOAD_SECRET;
    if (!secret || secret.length < 32) {
      console.error('[getUploadToken] JWT_UPLOAD_SECRET not configured or too short');
      return { success: false, errCode: 'SERVER_ERROR', errMsg: 'Upload service misconfigured' };
    }

    if (!ALLOWED_CATEGORIES.includes(category)) {
      return { success: false, errCode: 'INVALID_PARAM', errMsg: 'Invalid category' };
    }

    const uid = getUid();
    if (!uid) {
      return { success: false, errCode: 'UNAUTHORIZED', errMsg: 'Missing uid' };
    }

    if (targetPath !== undefined) {
      const parts = typeof targetPath === 'string' ? targetPath.split('/') : [];
      const valid =
        parts.length === 2 &&
        parts[0] === category &&
        parts[1].endsWith('.thumb.jpg') &&
        !targetPath.includes('..') &&
        !targetPath.includes('//');
      if (!valid) {
        return { success: false, errCode: 'INVALID_PARAM', errMsg: 'Invalid targetPath' };
      }
    }

    const payload = { uid, category, type: 'upload' };
    if (targetPath) payload.targetPath = targetPath;

    const token = jwt.sign(payload, secret, { expiresIn: '15m' });

    console.log(`[getUploadToken] issued | uid=${uid} | category=${category} | targetPath=${targetPath || '-'} | token[0..8]=${token.slice(0, 8)} | expiresIn=900s`);
    return { success: true, data: { token, expiresIn: 900 } };
  } catch (e) {
    return safeError('getUploadToken', e);
  }
};

module.exports = { getUploadUrl, getUploadToken };
