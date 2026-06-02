import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock uni global before importing api
const mockRequest = vi.fn()
const mockGetStorageSync = vi.fn().mockReturnValue('')
vi.stubGlobal('uni', {
  request: mockRequest,
  getStorageSync: mockGetStorageSync,
})

// Import after stubbing
const { api } = await import('../api')

function mockSuccess<T>(data: T) {
  mockRequest.mockImplementation(({ success }: any) => {
    success({ data: { success: true, data } })
  })
}

function mockApiError(errCode: string, errMsg: string) {
  mockRequest.mockImplementation(({ success }: any) => {
    success({ data: { success: false, errCode, errMsg } })
  })
}

function mockNetworkError(errMsg: string) {
  mockRequest.mockImplementation(({ fail }: any) => {
    fail({ errMsg })
  })
}

describe('api.call', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetStorageSync.mockReturnValue('')
  })

  it('sends POST to /api with type and payload', async () => {
    mockSuccess({ items: [] })
    await api.call('tactic.getTactics', { limit: 10 })

    expect(mockRequest).toHaveBeenCalledOnce()
    const callArgs = mockRequest.mock.calls[0][0]
    expect(callArgs.method).toBe('POST')
    expect(callArgs.url).toContain('/api')
    expect(callArgs.data).toEqual({ type: 'tactic.getTactics', payload: { limit: 10 } })
  })

  it('sends empty payload when none provided', async () => {
    mockSuccess(null)
    await api.call('admin.getSystemConfig')

    const callArgs = mockRequest.mock.calls[0][0]
    expect(callArgs.data.payload).toEqual({})
  })

  it('includes Authorization header when token exists in storage', async () => {
    mockGetStorageSync.mockReturnValue('test-jwt-token')
    mockSuccess({})
    await api.call('tactic.getTactics', {})

    const callArgs = mockRequest.mock.calls[0][0]
    expect(callArgs.header['Authorization']).toBe('Bearer test-jwt-token')
  })

  it('omits Authorization header when no token in storage', async () => {
    mockGetStorageSync.mockReturnValue('')
    mockSuccess({})
    await api.call('admin.getSystemConfig')

    const callArgs = mockRequest.mock.calls[0][0]
    expect(callArgs.header['Authorization']).toBeUndefined()
  })

  it('resolves with data when success is true', async () => {
    const expected = { _id: 'abc', name: 'My Tactic' }
    mockSuccess(expected)

    const result = await api.call('tactic.getTactics', {})
    expect(result).toEqual(expected)
  })

  it('throws AppError when success is false', async () => {
    mockApiError('USER_NOT_FOUND', 'User does not exist')

    await expect(api.call('user.getUserStats', {})).rejects.toMatchObject({
      errCode: 'USER_NOT_FOUND',
      errMsg: 'User does not exist',
    })
  })

  it('throws AppError with UNKNOWN_ERROR when errCode missing', async () => {
    mockRequest.mockImplementation(({ success }: any) => {
      success({ data: { success: false } })
    })

    await expect(api.call('tactic.getTactics', {})).rejects.toMatchObject({
      errCode: 'UNKNOWN_ERROR',
    })
  })

  it('throws NetworkError on network failure', async () => {
    mockNetworkError('request:fail timeout')

    await expect(api.call('tactic.getTactics', {})).rejects.toMatchObject({
      name: 'NetworkError',
    })
  })
})
