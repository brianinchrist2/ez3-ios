import { describe, it, expect } from 'vitest'
import { AppError } from '../AppError'

describe('AppError', () => {
  it('stores errCode and errMsg from constructor', () => {
    const err = new AppError('USER_NOT_FOUND', 'User does not exist')
    expect(err.errCode).toBe('USER_NOT_FOUND')
    expect(err.errMsg).toBe('User does not exist')
  })

  it('defaults errMsg to errCode when not provided', () => {
    const err = new AppError('PERMISSION_DENIED')
    expect(err.errMsg).toBe('PERMISSION_DENIED')
  })

  it('defaults status to 400', () => {
    const err = new AppError('MISSING_PARAMS')
    expect(err.status).toBe(400)
  })

  it('accepts custom status code', () => {
    const err = new AppError('UNAUTHORIZED', null, 401)
    expect(err.status).toBe(401)
  })

  it('is an instance of Error', () => {
    const err = new AppError('SYSTEM_ERROR')
    expect(err).toBeInstanceOf(Error)
  })

  it('sets the error name to AppError', () => {
    const err = new AppError('SYSTEM_ERROR')
    expect(err.name).toBe('AppError')
  })

  it('error message equals errMsg', () => {
    const err = new AppError('NOT_FOUND', 'Resource not found')
    expect(err.message).toBe('Resource not found')
  })

  it('error message equals errCode when errMsg is null', () => {
    const err = new AppError('NOT_FOUND', null)
    expect(err.message).toBe('NOT_FOUND')
  })
})
