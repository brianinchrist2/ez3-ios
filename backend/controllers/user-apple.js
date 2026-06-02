/**
 * File Name: user-apple.js
 * File Path: cloudfunctions/endzoneFunctions/controllers/user-apple.js
 * Version: v 1.0.0
 * Description: Apple Sign In handler for iOS App.
 *              Verifies identityToken using Apple JWKS, finds or creates user, returns uid.
 *              Uses `jose` for Workers-compatible JWT verification (replaces jsonwebtoken for RS256).
 */
const { db } = require('../utils/db')
const { generateUID, generateReferralCode } = require('../utils/helpers')

// Cache Apple JWKS for 24h (Apple rotates keys infrequently)
const _jwksCache = { keys: null, expiresAt: 0 }
const APPLE_JWKS_URL = 'https://appleid.apple.com/auth/keys'
const APPLE_ISSUER = 'https://appleid.apple.com'

async function _getAppleJWKS() {
  const now = Date.now()
  if (_jwksCache.keys && _jwksCache.expiresAt > now) return _jwksCache.keys
  const res = await fetch(APPLE_JWKS_URL)
  if (!res.ok) throw new Error(`Failed to fetch Apple JWKS: ${res.status}`)
  const { keys } = await res.json()
  _jwksCache.keys = keys
  _jwksCache.expiresAt = now + 24 * 60 * 60 * 1000
  return keys
}

/**
 * loginWithApple
 * @param {Object} event
 * @param {string} event.identityToken  Apple ID JWT (from Sign In with Apple)
 * @param {string} [event.expectedAudience]  Bundle ID, e.g. "com.endzone.ios"
 * @param {string} [event.fullName]  User's full name (only sent on first sign-in)
 * @returns {Promise<{success: boolean, user?: {uid: string}, errCode?: string, errMsg?: string}>}
 */
async function loginWithApple(event) {
  const { identityToken, expectedAudience, fullName } = event || {}
  if (!identityToken || typeof identityToken !== 'string') {
    return { success: false, errCode: 'MISSING_IDENTITY_TOKEN', errMsg: 'identityToken is required' }
  }

  // Verify JWT using jose (works in Workers via Web Crypto)
  let payload
  try {
    const { jwtVerify, importJWK, decodeProtectedHeader } = await import('jose')
    const header = decodeProtectedHeader(identityToken)
    const keys = await _getAppleJWKS()
    const key = keys.find(k => k.kid === header.kid && k.alg === header.alg)
    if (!key) {
      return { success: false, errCode: 'APPLE_KEY_NOT_FOUND', errMsg: 'Matching Apple public key not found' }
    }
    const publicKey = await importJWK(key, header.alg)
    const verifyOpts = { issuer: APPLE_ISSUER }
    if (expectedAudience) verifyOpts.audience = expectedAudience
    const verified = await jwtVerify(identityToken, publicKey, verifyOpts)
    payload = verified.payload
  } catch (err) {
    console.warn('[loginWithApple] JWT verify failed:', err.message)
    return { success: false, errCode: 'INVALID_APPLE_TOKEN', errMsg: 'Invalid Apple identity token' }
  }

  const appleUserId = payload.sub
  const email = payload.email || null
  if (!appleUserId) {
    return { success: false, errCode: 'INVALID_APPLE_PAYLOAD', errMsg: 'Apple token missing sub' }
  }

  // Find or create user
  const users = db.collection('users')
  const existing = await users.where({ 'identities.apple': appleUserId }).limit(1).get()
  let userDoc = existing.data && existing.data[0]

  if (!userDoc) {
    const uid = generateUID()
    const newUser = {
      uid,
      identities: { apple: appleUserId },
      email,
      account_level: 'BASIC',
      nickname: fullName || `User_${uid.slice(-6)}`,
      avatar: '',
      referral_code: generateReferralCode(),
      created_at: Date.now(),
      updated_at: Date.now(),
      registered_via: 'apple',
    }
    await users.add({ data: newUser })
    userDoc = newUser
    console.log(`[loginWithApple] new user created uid=${uid} sub=${appleUserId.slice(0, 8)}...`)
  } else {
    // Update last_login + opportunistic backfill of email if Apple sent it now
    const patch = { updated_at: Date.now(), last_login_at: Date.now() }
    if (email && !userDoc.email) patch.email = email
    await users.where({ uid: userDoc.uid }).update({ data: patch })
    console.log(`[loginWithApple] existing user uid=${userDoc.uid}`)
  }

  return {
    success: true,
    user: {
      uid: userDoc.uid,
      nickname: userDoc.nickname,
      avatar: userDoc.avatar,
      account_level: userDoc.account_level,
    },
  }
}

module.exports = { loginWithApple }
