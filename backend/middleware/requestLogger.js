/**
 * File Name: requestLogger.js
 * File Path: cloudfunctions/endzoneFunctions/middleware/requestLogger.js
 * Version: v 1.0.0
 * Version Notes:
 * 1. [Feature] Centralized request/response logger middleware.
 *    Replaces scattered console.log calls at the top of the /api handler.
 */

/**
 * Logs each request with action type, status code, duration, and uid.
 * Emits a warn if duration exceeds 1500ms.
 */
function requestLogger(req, res, next) {
  const start = Date.now();
  const action = (req.body && req.body.type) ? req.body.type : req.method + ' ' + req.path;

  res.on('finish', () => {
    const duration = Date.now() - start;
    const uid = req.uid || '-';
    const msg = `[${action}] ${res.statusCode} ${duration}ms uid=${uid}`;
    if (duration > 1500) {
      console.warn(`[Perf] Slow: ${msg}`);
    } else {
      console.log(`[API] ${msg}`);
    }
  });

  next();
}

module.exports = { requestLogger };
