/**
 * File Name: auth.js
 * File Path: cloudfunctions/endzoneFunctions/middleware/auth.js
 * Version: v 1.0.0
 * Version Notes:
 * 1. [Feature] Extracted JWT auth logic from server.js into a reusable middleware.
 *    Centralizes public route list and token verification in one place.
 */
const jwt = require('jsonwebtoken');

// Actions that do not require a Bearer token
const PUBLIC_ACTIONS = new Set([
  'user.loginUser',
  'user.getOpenId',
  'user.resolvePhoneCode',
  'admin.getSystemConfig',
  'stats.generateDaily',
  'team.dailyMaintenance',
  'tactic.getSharePreview',
]);

/**
 * Express middleware: verifies JWT for protected actions, attaches uid to req.
 * Public actions pass through without token check.
 */
function authMiddleware(req, res, next) {
  const event = req.body || {};
  const type = typeof event.type === 'string' ? event.type.trim() : '';

  if (PUBLIC_ACTIONS.has(type)) return next();

  const authHeader = req.headers.authorization || req.headers.Authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(String(authHeader));
  if (!match) {
    return res.status(401).json({ success: false, errCode: 'UNAUTHORIZED', errMsg: 'Missing bearer token' });
  }

  const authSecret = process.env.JWT_AUTH_SECRET || process.env.JWT_UPLOAD_SECRET;
  if (!authSecret || authSecret.length < 32) {
    return res.status(500).json({ success: false, errCode: 'SERVER_ERROR', errMsg: 'Auth service misconfigured' });
  }

  try {
    const decoded = jwt.verify(match[1], authSecret);
    if (!decoded || decoded.type !== 'auth' || !decoded.uid) {
      return res.status(401).json({ success: false, errCode: 'UNAUTHORIZED', errMsg: 'Invalid auth token' });
    }
    req.uid = decoded.uid;
  } catch (err) {
    return res.status(401).json({ success: false, errCode: 'UNAUTHORIZED', errMsg: 'Invalid or expired token' });
  }

  next();
}

module.exports = { authMiddleware, PUBLIC_ACTIONS };
