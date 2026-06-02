import { describe, it, expect } from 'vitest'
import validate from '../validator'

describe('validate.string', () => {
  it('returns null for valid string', () => {
    expect(validate.string('hello', 'name')).toBeNull()
  })

  it('returns error when value is undefined', () => {
    expect(validate.string(undefined, 'name')).toBe('name is required')
  })

  it('returns error when value is null', () => {
    expect(validate.string(null, 'name')).toBe('name is required')
  })

  it('returns error when value is not a string', () => {
    expect(validate.string(42, 'name')).toBe('name must be a string')
  })

  it('returns error when string is empty after trim', () => {
    expect(validate.string('   ', 'name')).toBe('name cannot be empty')
  })

  it('returns error when string exceeds maxLength', () => {
    expect(validate.string('a'.repeat(501), 'name')).toBe('name exceeds max length (500)')
  })

  it('accepts string at exactly maxLength', () => {
    expect(validate.string('a'.repeat(500), 'name')).toBeNull()
  })

  it('accepts custom maxLength', () => {
    expect(validate.string('hello world', 'name', 5)).toBe('name exceeds max length (5)')
  })
})

describe('validate.optionalString', () => {
  it('returns null for undefined', () => {
    expect(validate.optionalString(undefined, 'field')).toBeNull()
  })

  it('returns null for null', () => {
    expect(validate.optionalString(null, 'field')).toBeNull()
  })

  it('returns null for empty string', () => {
    expect(validate.optionalString('', 'field')).toBeNull()
  })

  it('validates non-empty string normally', () => {
    expect(validate.optionalString('hello', 'field')).toBeNull()
  })

  it('returns error when non-empty string is too long', () => {
    expect(validate.optionalString('a'.repeat(501), 'field')).toBe('field exceeds max length (500)')
  })
})

describe('validate.id', () => {
  it('returns null for valid id', () => {
    expect(validate.id('abc123', 'userId')).toBeNull()
  })

  it('returns error when id exceeds 64 chars', () => {
    expect(validate.id('a'.repeat(65), 'userId')).toBe('userId exceeds max length (64)')
  })

  it('returns error when id is empty string', () => {
    expect(validate.id('', 'userId')).toBe('userId cannot be empty')
  })
})

describe('validate.array', () => {
  it('returns null for valid array', () => {
    expect(validate.array([1, 2, 3], 'items')).toBeNull()
  })

  it('returns error when value is not an array', () => {
    expect(validate.array('not-an-array', 'items')).toBe('items must be an array')
  })

  it('returns error when value is falsy', () => {
    expect(validate.array(null, 'items')).toBe('items is required')
  })

  it('returns error when array exceeds maxItems', () => {
    expect(validate.array(new Array(101).fill(0), 'items')).toBe('items exceeds max items (100)')
  })

  it('accepts custom maxItems', () => {
    expect(validate.array([1, 2, 3], 'items', 2)).toBe('items exceeds max items (2)')
  })
})

describe('validate.check', () => {
  it('returns null when all checks pass', () => {
    expect(validate.check(null, null, null)).toBeNull()
  })

  it('returns first error found', () => {
    const result = validate.check(null, 'name is required', 'email is required')
    expect(result).toEqual({ success: false, errCode: 'MISSING_PARAMS', errMsg: 'name is required' })
  })

  it('returns error when first check fails', () => {
    const result = validate.check('field is required')
    expect(result).not.toBeNull()
    expect(result?.errCode).toBe('MISSING_PARAMS')
  })
})
