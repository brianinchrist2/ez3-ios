/**
 * File Name: validator.js
 * File Path: cloudfunctions/endzoneFunctions/utils/validator.js
 * Version: v 1.0.0
 * Description: Lightweight input validator for cloud function parameters.
 * No external dependencies — pure JS.
 */

const validate = {
  /** Check required string with optional max length */
  string(value, fieldName, maxLength = 500) {
    if (value === undefined || value === null) return `${fieldName} is required`;
    if (typeof value !== 'string') return `${fieldName} must be a string`;
    const trimmed = value.trim();
    if (trimmed.length === 0) return `${fieldName} cannot be empty`;
    if (trimmed.length > maxLength) return `${fieldName} exceeds max length (${maxLength})`;
    return null; // valid
  },

  /** Check optional string */
  optionalString(value, fieldName, maxLength = 500) {
    if (value === undefined || value === null || value === '') return null;
    return validate.string(value, fieldName, maxLength);
  },

  /** Check required ID (non-empty string, max 64 chars) */
  id(value, fieldName = 'id') {
    return validate.string(value, fieldName, 64);
  },

  /** Check array with optional element type */
  array(value, fieldName, maxItems = 100) {
    if (!value) return `${fieldName} is required`;
    if (!Array.isArray(value)) return `${fieldName} must be an array`;
    if (value.length > maxItems) return `${fieldName} exceeds max items (${maxItems})`;
    return null;
  },

  /** Run multiple checks, return first error or null */
  check(...results) {
    for (const r of results) {
      if (r) return { success: false, errCode: 'MISSING_PARAMS', errMsg: r };
    }
    return null; // all valid
  }
};

module.exports = validate;
