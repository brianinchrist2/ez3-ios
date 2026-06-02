/**
 * File Name: AppError.js
 * File Path: cloudfunctions/endzoneFunctions/utils/AppError.js
 * Version: v 1.0.0
 * Version Notes:
 * 1. [Feature] Standardized error class for all controller exceptions.
 *    Replaces 97+ scattered `return { success: false, errCode, errMsg }` patterns.
 */

class AppError extends Error {
  /**
   * @param {string} errCode - Machine-readable error code (e.g. 'TEAM_NOT_FOUND')
   * @param {string|null} errMsg - Human-readable message (defaults to errCode)
   * @param {number} status - HTTP status code (default 400)
   */
  constructor(errCode, errMsg = null, status = 400) {
    super(errMsg || errCode);
    this.errCode = errCode;
    this.errMsg = errMsg || errCode;
    this.status = status;
    this.name = 'AppError';
  }
}

module.exports = AppError;
