/**
 * File Name: RegistryValidator.js
 * File Path: cloudfunctions/endzoneFunctions/utils/RegistryValidator.js
 */

const { ACCOUNT_LEVELS } = require('./helpers');

class RegistryValidator {
  /**
   * Validates the feature registry schema and semantics.
   * @param {Object} registry - The registry data
   */
  static validate(registry) {
    if (!registry || typeof registry !== 'object') {
      throw new Error('Registry is empty or invalid');
    }

    if (!registry.features || typeof registry.features !== 'object') {
      throw new Error('Registry missing "features" object');
    }

    const featureKeys = Object.keys(registry.features);
    const seenUsageKeys = new Set();

    for (const featureId of featureKeys) {
      const feature = registry.features[featureId];

      if (!feature.name) {
        throw new Error(`Feature ${featureId} missing name`);
      }

      if (!feature.levels || typeof feature.levels !== 'object') {
        throw new Error(`Feature ${featureId} missing levels`);
      }

      // Check level monotonicity (BASIC <= TRIAL <= TEAM <= CLUB)
      // Note: In some cases they may be equal, but not decreasing.
      // Exception for AI points? No, points should also follow this.
      let lastVal = -1;
      for (const level of ACCOUNT_LEVELS) {
        const val = feature.levels[level];
        // Treat null/undefined/empty string as missing - will use fallback in getLevelConfig
        if (val === null || val === undefined || val === '') {
          console.warn(`Feature ${featureId} level ${level} is missing/invalid, will use BASIC fallback`);
          continue; // Skip validation for missing levels
        }
        if (typeof val !== 'number') {
          console.warn(`Feature ${featureId} level ${level} (${typeof val}) is not a number, will use BASIC fallback`);
          continue;
        }
        if (val < lastVal && lastVal !== -1) {
          // Monotonicity check: allow equality, warn on decrease.
          // Some features might be 0 for BASIC/TRIAL but then increase.
          console.warn(`Feature ${featureId} level ${level} (${val}) is less than ${ACCOUNT_LEVELS[ACCOUNT_LEVELS.indexOf(level) - 1]} (${lastVal}). Is this intentional?`);
        }
        lastVal = val;
      }

      if (feature.usage_key) {
        if (seenUsageKeys.has(feature.usage_key)) {
          throw new Error(`Duplicate usage_key: ${feature.usage_key} in ${featureId}`);
        }
        seenUsageKeys.add(feature.usage_key);
      }
    }

    return true;
  }
}

module.exports = RegistryValidator;
