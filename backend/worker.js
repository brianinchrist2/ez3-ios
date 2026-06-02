/**
 * File Name: worker.js
 * File Path: cloudfunctions/endzoneFunctions/worker.js
 * Version: v 1.0.0
 * Description: Cloudflare Workers entry point using Hono.
 *              Reuses controllers/, models/, utils/, and the main() dispatcher from index.js.
 *              The legacy server.js (Express) remains for WeChat Mini-Program traffic on Tencent CloudRun.
 */

import { Hono } from 'hono'
import { cors } from 'hono/cors'
import jwt from 'jsonwebtoken'
import path from 'node:path'
import EventEmitter from 'node:events'

// ── EventEmitter safety patch ─────────────────────────────────────────────────
// MongoDB driver's internal sockets and topology emit 'error' events with no
// listener during cold-start connection setup.  In CF Workers that fires as a
// synchronous uncaught exception and terminates the isolate with error 1101.
// Patching EventEmitter.prototype.emit absorbs these before they propagate.
let _eeAbsorbedCount = 0
try {
  const _origEmit = EventEmitter.prototype.emit
  EventEmitter.prototype.emit = function patchedEmit(type, ...args) {
    if (type === 'error' && (!this.listenerCount || this.listenerCount('error') === 0)) {
      _eeAbsorbedCount++
      console.error('[EE] Absorbed unhandled error event #' + _eeAbsorbedCount + ':', args[0]?.message || String(args[0]))
      return false
    }
    return _origEmit.call(this, type, ...args)
  }
} catch (e) {
  console.error('[EE] Failed to patch EventEmitter:', e?.message)
}

// Global guard: prevent unhandled Promise rejections from crashing the isolate (error 1101).
// Cloudflare Workers terminates the isolate on any unhandled rejection; this catches stragglers
// from fire-and-forget tasks, MongoDB keepalive events, or AWS SDK background retries.
if (typeof self !== 'undefined' && typeof self.addEventListener === 'function') {
  self.addEventListener('unhandledrejection', (event) => {
    console.error('[Worker] Unhandled rejection:', event.reason?.message || String(event.reason))
    event.preventDefault()
  })
  // Catch ALL synchronous uncaught exceptions — including EventEmitter 'error' throws
  // that escape the prototype patch (e.g. from bundled-in copies of EventEmitter).
  self.addEventListener('error', (event) => {
    console.error('[Worker] Uncaught error:', event.message, event.filename, event.lineno)
    event.preventDefault()
  })
}

// Catch synchronous uncaught exceptions (e.g. EventEmitter 'error' events from MongoDB
// driver internals or AWS SDK streams) that bypass Promise try-catch.
// Without this, CF Workers terminates the isolate with error 1101 on any uncaught throw.
if (typeof process !== 'undefined' && typeof process.on === 'function') {
  process.on('uncaughtException', (err) => {
    console.error('[Worker] Uncaught exception suppressed:', err?.message, err?.stack?.slice(0, 300))
  })
}

// Cloudflare Workers env binding: env vars and secrets are injected per-request.
// We mirror them into process.env at first request so existing code (db.js, r2-adapter.js,
// wechat-api.js, controllers) keeps using process.env transparently.
let _envBootstrapped = false
function bootstrapEnv(env) {
  if (_envBootstrapped) return
  for (const [k, v] of Object.entries(env || {})) {
    if (typeof v === 'string' && !process.env[k]) process.env[k] = v
  }
  // Force Workers-safe path in wechat-api.js to skip https.Agent (no `https` module here).
  process.env.NO_HTTPS_AGENT = '1'
  _envBootstrapped = true
}

// Lazy-loaded after env bootstrap (so db.js sees MONGO_URI at module load time).
let _depsLoaded = false
let _deps = null
async function loadDeps() {
  if (_depsLoaded) return _deps

  // Dynamic import with CommonJS interop:
  // The bundler wraps CommonJS modules as default exports
  const indexModule = await import('./index.js')
  const dbModule = await import('./utils/db.js')
  const r2Module = await import('./utils/r2-adapter.js')

  // Extract main: try both named export and CommonJS default wrapping
  const main =
    indexModule.main ||
    (indexModule.default && indexModule.default.main) ||
    (typeof indexModule.default === 'function' && indexModule.default.main)
  if (!main || typeof main !== 'function') {
    // Fallback: if entire default is the exports object with main property
    const defaultExports = indexModule.default || indexModule
    if (defaultExports && typeof defaultExports === 'object' && typeof defaultExports.main === 'function') {
      _deps = {
        main: defaultExports.main,
        runWithContext: dbModule.default?.runWithContext || dbModule.runWithContext,
        waitForConnection: dbModule.default?.waitForConnection || dbModule.waitForConnection,
        uploadToR2: r2Module.default?.uploadToR2 || r2Module.uploadToR2
      }
      _depsLoaded = true
      return _deps
    }
    throw new Error(`Failed to load main from index.js. Exports: ${JSON.stringify(Object.keys(indexModule))}`)
  }

  const runWithContext = dbModule.runWithContext || dbModule.default?.runWithContext
  const waitForConnection = dbModule.waitForConnection || dbModule.default?.waitForConnection
  const uploadToR2 = r2Module.uploadToR2 || r2Module.default?.uploadToR2

  _deps = { main, runWithContext, waitForConnection, uploadToR2 }
  _depsLoaded = true
  return _deps
}

// Allowed file-prefixes for /files and /upload (mirrors server.js)
const ALLOWED_PREFIXES = ['avatars', 'teams', 'thumbnails', 'ai_analysis_videos', 'feedbacks', 'ads', 'fonts', 'tactic_scans']

// Public actions that bypass JWT verification (mirrors middleware/auth.js)
const PUBLIC_ACTIONS = new Set([
  'user.loginUser',
  'user.loginWithApple',
  'user.getOpenId',
  'user.resolvePhoneCode',
  'admin.getSystemConfig',
  'stats.generateDaily',
  'team.dailyMaintenance',
  'tactic.getSharePreview',
  'subscription.listPlans',
])

function verifyAuthToken(authHeader, authSecret) {
  const match = /^Bearer\s+(.+)$/i.exec(String(authHeader || ''))
  if (!match) return { error: 'Missing bearer token' }
  if (!authSecret || authSecret.length < 32) return { error: 'Auth service misconfigured' }
  try {
    const decoded = jwt.verify(match[1], authSecret)
    if (!decoded || decoded.type !== 'auth' || !decoded.uid) return { error: 'Invalid auth token' }
    return { uid: decoded.uid }
  } catch (e) {
    return { error: 'Invalid or expired token' }
  }
}

const app = new Hono()

app.use('*', cors({
  origin: (origin) => origin || '*',
  allowHeaders: ['Authorization', 'Content-Type', 'X-Requested-With'],
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  maxAge: 600,
}))

// Bootstrap env on every request (no-op after first)
app.use('*', async (c, next) => {
  bootstrapEnv(c.env)
  await next()
})

// ── Health check ─────────────────────────────────────────────────────────────
app.get('/health', (c) => c.json({
  status: 'OK',
  engine: 'mongodb-atlas',
  runtime: 'cloudflare-workers',
  eePatchApplied: EventEmitter.prototype.emit.name === 'patchedEmit',
  eeAbsorbedErrors: _eeAbsorbedCount,
  time: new Date().toISOString(),
}))

// ── R2 file proxy (GET /files/*) ─────────────────────────────────────────────
// Uses R2 binding (c.env.R2) for direct edge access — faster than HTTP proxy to R2_PUBLIC_URL.
app.get('/files/*', async (c) => {
  try {
    const raw = c.req.path.replace(/^\/files\//, '')
    const decoded = decodeURIComponent(raw)
    const normalized = path.posix.normalize(decoded).replace(/\\/g, '/')

    if (normalized.startsWith('..') || normalized.includes('/../') || normalized.startsWith('/')) {
      return c.json({ success: false, error: 'Access denied' }, 403)
    }
    const prefix = normalized.split('/')[0]
    if (!ALLOWED_PREFIXES.includes(prefix)) {
      return c.json({ success: false, error: 'Invalid path prefix' }, 400)
    }

    // Prefer R2 binding when available, fall back to HTTP proxy via R2_PUBLIC_URL
    if (c.env.R2) {
      const range = c.req.header('range')
      const opts = {}
      if (range) {
        const m = /bytes=(\d+)-(\d*)/.exec(range)
        if (m) {
          const offset = Number(m[1])
          const length = m[2] ? Number(m[2]) - offset + 1 : undefined
          opts.range = length ? { offset, length } : { offset }
        }
      }
      const obj = await c.env.R2.get(normalized, opts)
      if (!obj) return c.json({ success: false, error: 'File not found' }, 404)

      const headers = new Headers()
      obj.writeHttpMetadata(headers)
      headers.set('Cache-Control', 'public, max-age=31536000')
      headers.set('Accept-Ranges', 'bytes')
      if (range && obj.range) {
        headers.set('Content-Range', `bytes ${obj.range.offset}-${obj.range.offset + (obj.range.length || 0) - 1}/${obj.size}`)
        return new Response(obj.body, { status: 206, headers })
      }
      return new Response(obj.body, { headers })
    }

    // Fallback: proxy from R2_PUBLIC_URL
    const publicBase = (c.env.R2_PUBLIC_URL || '').trim().replace(/\/$/, '')
    if (!publicBase) return c.json({ success: false, error: 'R2 not configured' }, 500)
    const upstream = await fetch(`${publicBase}/${normalized}`, {
      headers: c.req.header('range') ? { Range: c.req.header('range') } : {},
    })
    if (upstream.status === 404) return c.json({ success: false, error: 'File not found' }, 404)
    return new Response(upstream.body, { status: upstream.status, headers: upstream.headers })
  } catch (err) {
    console.error('[Files] Error:', err.message)
    return c.json({ success: false, error: 'Upstream error' }, 502)
  }
})

// ── POST /upload — streaming upload (replaces multer + /tmp) ─────────────────
app.post('/upload', async (c) => {
  try {
    const formData = await c.req.formData()
    const file = formData.get('file')
    const token = formData.get('token')
    const category = String(formData.get('category') || 'avatars')

    if (!file || typeof file === 'string') {
      return c.json({ success: false, error: 'No file provided' }, 400)
    }
    if (!token) {
      return c.json({ success: false, error: 'Missing upload token' }, 401)
    }
    if (!ALLOWED_PREFIXES.includes(category)) {
      return c.json({ success: false, error: 'Invalid category' }, 400)
    }

    // Verify upload JWT
    let decoded
    try {
      decoded = jwt.verify(String(token), c.env.JWT_UPLOAD_SECRET)
    } catch {
      return c.json({ success: false, error: 'Invalid or expired token' }, 401)
    }
    if (decoded.type !== 'upload') return c.json({ success: false, error: 'Invalid token type' }, 401)
    if (decoded.category !== category) return c.json({ success: false, error: 'Token category mismatch' }, 401)

    const ext = (file.name.split('.').pop() || 'bin').toLowerCase()
    let cloudPath
    if (decoded.targetPath) {
      const tp = String(decoded.targetPath)
      const parts = tp.split('/')
      const valid = parts.length === 2 && parts[0] === category && parts[1].endsWith('.thumb.jpg') && !tp.includes('..') && !tp.includes('//')
      if (!valid) return c.json({ success: false, error: 'Invalid targetPath' }, 400)
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        return c.json({ success: false, error: 'Thumbnail must be an image' }, 400)
      }
      cloudPath = tp
    } else {
      cloudPath = `${category}/${Date.now()}-${Math.random().toString(36).substr(2, 9)}.${ext}`
    }

    const arrayBuf = await file.arrayBuffer()

    // Use R2 binding directly — avoids AWS SDK's fs.readFile calls in Workers runtime.
    // Falls back to AWS SDK (S3-compatible) only if R2 binding is absent (local dev).
    if (c.env.R2) {
      await c.env.R2.put(cloudPath, arrayBuf, {
        httpMetadata: { contentType: file.type || 'application/octet-stream' },
        customMetadata: { cacheControl: 'max-age=31536000' },
      })
    } else {
      // Fallback path: only reached in local wrangler dev without R2 binding.
      const { uploadToR2 } = await loadDeps()
      const buffer = Buffer.from(arrayBuf)
      await uploadToR2(buffer, cloudPath, file.type || 'application/octet-stream')
    }

    return c.json({ success: true, data: { cloudPath } })
  } catch (err) {
    console.error('[Upload] Error:', err.message, err.stack)
    return c.json({ success: false, errCode: 'UPLOAD_ERROR', errMsg: err.message }, 500)
  }
})

// ── POST /api — main dispatcher (JWT auth + main()) ──────────────────────────
app.post('/api', async (c) => {
  try {
    const event = await c.req.json().catch(() => ({}))
    const type = typeof event.type === 'string' ? event.type.trim() : ''

    // Load deps first (before auth check)
    let deps
    try {
      deps = await loadDeps()
    } catch (loadErr) {
      console.error('[API] Failed to load dependencies:', loadErr.message)
      throw loadErr
    }
    const { main, runWithContext, waitForConnection } = deps

    // Ensure MongoDB connection is ready before handling the request.
    // On cold isolates, the background connect() may not have finished yet.
    if (waitForConnection) {
      try { await waitForConnection() } catch (_) { /* connection error surfaced per-query */ }
    }

    let uid = null
    if (!PUBLIC_ACTIONS.has(type)) {
      const authSecret = c.env.JWT_AUTH_SECRET || c.env.JWT_UPLOAD_SECRET
      const result = verifyAuthToken(c.req.header('authorization'), authSecret)
      if (result.error) {
        return c.json({ success: false, errCode: 'UNAUTHORIZED', errMsg: result.error }, 401)
      }
      uid = result.uid
    }

    // Flatten event.payload into top-level for controller compatibility.
    // iOS clients send { type, payload: {...} }; WeChat clients sent { type, ...params }.
    // Controllers always read event.param (not event.payload.param).
    const flatEvent = event.payload && typeof event.payload === 'object'
      ? { ...event, ...event.payload }
      : event

    const ctx = { openId: null, uid, appId: 'ios-app', unionId: '' }
    const result = await runWithContext(ctx, async () => {
      const resp = await main(flatEvent, {})
      const loginTypes = ['user.loginUser', 'user.autoRegister', 'user.loginWithApple']
      if (resp && resp.success && loginTypes.includes(type)) {
        const newUid = resp.user?.uid || resp.uid
        const authSecret = c.env.JWT_AUTH_SECRET || c.env.JWT_UPLOAD_SECRET
        if (newUid && authSecret) {
          resp.token = jwt.sign({ type: 'auth', uid: newUid }, authSecret, { expiresIn: '30d' })
        }
      }
      return resp
    })

    return c.json(result)
  } catch (err) {
    console.error('[API] Dispatch Error:', err.message, err.stack?.slice(0, 500))
    return c.json({ success: false, errCode: 'SYSTEM_ERROR', errMsg: err.message }, 500)
  }
})

// ── Catch-all 404 ────────────────────────────────────────────────────────────
app.notFound((c) => c.json({ success: false, errCode: 'NOT_FOUND', errMsg: 'Route not found' }, 404))

// ── Cloudflare Workers export ────────────────────────────────────────────────
// Wrap app.fetch in a top-level try-catch so ANY unhandled exception (including
// synchronous EventEmitter 'error' events from MongoDB driver internals) is caught
// and returned as a JSON response rather than crashing the isolate (error 1101).
async function safeFetch(req, env, ctx) {
  try {
    return await app.fetch(req, env, ctx)
  } catch (err) {
    console.error('[FATAL] Top-level exception:', err?.message, err?.stack?.slice(0, 300))
    return new Response(
      JSON.stringify({ success: false, errCode: 'FATAL_ERROR', errMsg: err?.message || 'Internal error' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    )
  }
}

export default {
  fetch: safeFetch,

  // Scheduled cron handler. wrangler.toml [triggers] crons defines:
  //   "30 16 * * *"  → cron.downgradeExpiredTrials  (00:30 UTC+8)
  //   "0 1 * * *"    → team.dailyMaintenance        (09:00 UTC+8)
  // Both routes exist in index.js routeMap, so we dispatch via main() for consistency.
  async scheduled(event, env, ctx) {
    bootstrapEnv(env)
    const { main, runWithContext } = await loadDeps()
    const baseCtx = { openId: null, uid: null, appId: 'cron', unionId: '' }
    const cronToType = {
      '30 16 * * *': 'cron.downgradeExpiredTrials',
      '0 1 * * *': 'team.dailyMaintenance',
    }
    const type = cronToType[event.cron]
    if (!type) {
      console.warn('[Cron] No handler for cron:', event.cron)
      return
    }
    try {
      console.log(`[Cron] ${type} triggered`)
      await runWithContext(baseCtx, () => main({ type, payload: {} }, {}))
    } catch (err) {
      console.error('[Cron] Handler error:', err.message, err.stack)
    }
  },
}
