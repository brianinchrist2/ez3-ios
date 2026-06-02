/**
 * File Name: sync-helper.js
 * Logic: Unified TCB -> Cloudflare R2 Sync Helper
 * Version: v 1.1.0
 * Changes: Added idempotency check (fileExistsInR2) and auto MIME detection
 */
const axios = require('axios');
const https = require('https');
const { uploadToR2, fileExistsInR2, config: r2Config } = require('./r2-adapter');
const { getAccessToken } = require('./wechat-api');
let _httpsAgent = null;
function getHttpsAgent() {
  if (!_httpsAgent) _httpsAgent = new https.Agent({ rejectUnauthorized: false });
  return _httpsAgent;
}

// 提取 TCB 环境信息的辅助函数
function getTacticEnvInfo(rawPath) {
    // 1. 优先从显式环境变量读取 (由注入脚本或云端控制台设置)
    if (process.env.TCB_HOST) {
        return {
            host: process.env.TCB_HOST,
            cdnBaseUrl: `https://${process.env.TCB_HOST}.tcb.qcloud.la/`
        };
    }

    // 2. 动态自感知逻辑：如果未设置 TCB_HOST，则根据运行环境 ID 拼装
    // 这里的 1400779143 是您的固定 AppId 标识，7072 是固定前缀
    const envId = process.env.TCB_ENV_ID || 'prod-7gpzjnt49a5c1138';
    const host = `7072-${envId}-1400779143`;
    
    // 3. 路径嗅探：如果输入路径自带域名信息，优先提取
    let currentHost = host;
    if (rawPath && rawPath.startsWith('cloud://')) {
        const match = rawPath.match(/^cloud:\/\/([^\.]+)\.([^\/]+)\//);
        if (match && match[2]) currentHost = match[2];
    }
    
    return {
        host: currentHost,
        cdnBaseUrl: `https://${currentHost}.tcb.qcloud.la/`
    };
}

/**
 * Extract relative path from any input format:
 *   - cloud://env.host/path → path
 *   - https://domain/path → path
 *   - relative/path → relative/path (unchanged)
 */
function getRelativePath(rawPath) {
    if (!rawPath || typeof rawPath !== 'string') return rawPath;
    // Already a relative path — just strip leading slashes
    if (!rawPath.startsWith('cloud://') && !rawPath.startsWith('http')) {
        return rawPath.replace(/^\/+/, '');
    }
    // cloud:// format
    if (rawPath.startsWith('cloud://')) {
        const match = rawPath.match(/^cloud:\/\/[^\/]+\/(.+)$/);
        return match ? match[1] : rawPath;
    }
    // HTTP(S) URL — extract pathname
    try {
        const url = new URL(rawPath);
        return url.pathname.replace(/^\/+/, '');
    } catch {
        return rawPath;
    }
}

/**
 * Detect MIME content type from file extension
 */
function detectContentType(filePath) {
    if (!filePath) return 'application/octet-stream';
    const ext = filePath.split('.').pop().toLowerCase();
    const map = {
        png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
        gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
        mp4: 'video/mp4', mov: 'video/quicktime', pdf: 'application/pdf'
    };
    return map[ext] || 'application/octet-stream';
}

/**
 * Sync a file from TCB to R2 (idempotent — skips if already present in R2)
 * @param {string} rawPath - Source path (cloud:// or relative)
 * @param {string} [contentType] - MIME type
 * @param {object} [options] - Sync options
 * @param {boolean} [options.autoCleanup=false] - Whether to delete source from TCB after success
 */
async function syncFileToR2(rawPath, contentType, options = {}) {
    if (!rawPath) return null;
    const { autoCleanup = false } = options;

    const envInfo = getTacticEnvInfo(rawPath);
    const r2Path = getRelativePath(rawPath);

    // 2. Map to public CDN URL for stable download inside Docker container
    let downloadUrl;
    if (rawPath.startsWith('http')) {
        downloadUrl = rawPath;
    } else {
        downloadUrl = envInfo.cdnBaseUrl + r2Path;
    }
    const mimeType = contentType || detectContentType(r2Path);

    // 4. Idempotency check
    const exists = await fileExistsInR2(r2Path);
    if (exists) {
        console.log(`[SYNC_R2] Already synced: ${r2Path}`);
        // If it exists in R2 but we want cleanup, still try deleting from TCB
        if (autoCleanup) {
            deleteFromTcb(rawPath).catch(() => {});
        }
        return `${r2Config.publicUrl}/${r2Path}`;
    }

    try {
        console.log(`[SYNC_R2] Fetching from TCB: ${downloadUrl}`);
        const response = await axios({
            method: 'get',
            url: downloadUrl,
            responseType: 'arraybuffer',
            timeout: 30000,
            headers: {
                // 增加 UA 防止被腾讯云 WAF 拦截 (418 Error)
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36',
                'Referer': 'https://servicewechat.com/'
            }
        });

        if (!response.data || response.data.length === 0) throw new Error('Empty buffer');

        console.log(`[SYNC_R2] Uploading to R2: ${r2Path} (${mimeType})`);
        const res = await uploadToR2(response.data, r2Path, mimeType);
        
        // [Cleanup] New: Optional auto cleanup
        if (autoCleanup) {
            console.log(`[SYNC_R2] Triggering auto cleanup for: ${rawPath}`);
            deleteFromTcb(rawPath).catch(err => {
                console.warn(`[SYNC_R2] Auto cleanup failed: ${err.message}`);
            });
        }

        return res.url;
    } catch (err) {
        console.warn(`[SYNC_R2] Failed for ${rawPath}: ${err.message}`);
        return null;
    }
}

function toTcbFileId(rawPath) {
    if (!rawPath || typeof rawPath !== 'string') return null;
    if (rawPath.startsWith('cloud://')) return rawPath;

    const relative = getRelativePath(rawPath);
    const envInfo = getTacticEnvInfo(rawPath);
    const envId = process.env.TCB_ENV_ID || 'prod-7gpzjnt49a5c1138';
    return `cloud://${envId}.${envInfo.host}/${relative}`;
}

async function deleteFromTcb(rawPath) {
    const env = process.env.TCB_ENV_ID;
    const fileid = toTcbFileId(rawPath);
    if (!fileid) return false;

    const token = await getAccessToken();
    const url = `https://api.weixin.qq.com/tcb/batchdeletefile?access_token=${token}`;
    const resp = await axios.post(
        url,
        { env, fileid_list: [fileid] },
        {
            timeout: 10000,
            httpsAgent: getHttpsAgent(),
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Referer': 'https://servicewechat.com/'
            }
        }
    );
    const data = resp.data || {};
    if (data.errcode !== 0) {
        throw new Error(`batchdeletefile failed: ${data.errmsg || data.errcode}`);
    }
    console.log(`[SYNC_R2] Deleted from TCB: ${fileid}`);
    return true;
}

/**
 * Strict sync path:
 * 1) Upload to R2 (await, throws if failed)
 * 2) Delete TCB source file — only when DELETE_FILES=true (best-effort)
 *
 * DELETE_FILES env var (default false):
 *   false — keep TCB file; serve resources from TCB (ICP compliant)
 *   true  — delete TCB file after R2 sync; serve from R2 with custom domain
 */
async function syncFileToR2Now(rawPath, contentType, options = {}) {
    const r2Url = await syncFileToR2(rawPath, contentType);
    if (!r2Url) {
        throw new Error('SYNC_R2_FAILED');
    }
    const shouldDelete = process.env.DELETE_FILES === 'true';
    if (shouldDelete) {
        try {
            await deleteFromTcb(rawPath);
        } catch (e) {
            console.warn(`[SYNC_R2] TCB delete failed for ${rawPath}: ${e.message}`);
        }
    }
    return r2Url;
}

/**
 * Sync a file from TCB to R2 and return the relative R2 path (not the full URL).
 * This is used when callers need to store a path string (e.g. 'avatars/xxx.png')
 * in the database rather than a full HTTPS URL.
 *
 * Bug fix: This function was imported by user.js but was never defined or exported,
 * causing a runtime TypeError ("syncAndGetPath is not a function") that crashed the
 * container and surfaced as cloud.callContainer error code 102002.
 *
 * @param {string} rawPath - Relative or Absolute TCB cloud path
 * @param {string} [contentType] - MIME type (auto-detected from extension if omitted)
 * @returns {Promise<string|null>} - Returns relative R2 path on success, null on failure
 */
async function syncAndGetPath(rawPath, contentType) {
    if (!rawPath) return null;
    const url = await syncFileToR2(rawPath, contentType);
    if (!url) return null;
    // Extract the relative path (e.g. 'avatars/xxx.png') from the full R2 URL.
    // We use getRelativePath on the original rawPath to keep it consistent with
    // what was uploaded as the R2 key.
    return getRelativePath(rawPath);
}

module.exports = { syncFileToR2, syncAndGetPath, syncFileToR2Now };
