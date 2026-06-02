import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'

// Mock uni global
const storage: Record<string, unknown> = {}
const mockUni = {
  getStorageSync: vi.fn((key: string) => storage[key] ?? ''),
  setStorageSync: vi.fn((key: string, val: unknown) => { storage[key] = val }),
  removeStorageSync: vi.fn((key: string) => { delete storage[key] }),
}
vi.stubGlobal('uni', mockUni)

// Mock api.call
vi.mock('@/services/api', () => ({
  api: { call: vi.fn() },
}))

const { api } = await import('@/services/api')
const { useAuthStore } = await import('../auth')

describe('useAuthStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    Object.keys(storage).forEach(k => delete storage[k])
  })

  describe('initial state', () => {
    it('starts with empty token and null user', () => {
      const store = useAuthStore()
      expect(store.token).toBe('')
      expect(store.user).toBeNull()
      expect(store.isAuthenticated).toBe(false)
    })
  })

  describe('restore()', () => {
    it('restores token and user from storage', () => {
      storage['auth_token'] = 'stored-token'
      storage['auth_user'] = { _id: 'u1', uid: 'u_abc', account_level: 'BASIC', identities: {} }

      const store = useAuthStore()
      store.restore()

      expect(store.token).toBe('stored-token')
      expect(store.user).toEqual({ _id: 'u1', uid: 'u_abc', account_level: 'BASIC', identities: {} })
      expect(store.isAuthenticated).toBe(true)
    })

    it('stays unauthenticated when storage is empty', () => {
      const store = useAuthStore()
      store.restore()
      expect(store.isAuthenticated).toBe(false)
    })
  })

  describe('loginWithApple()', () => {
    it('sets token and user on success', async () => {
      const user = { _id: 'u1', uid: 'u_abc', account_level: 'BASIC' as const, identities: { apple: 'ap1' } }
      vi.mocked(api.call).mockResolvedValue({ token: 'new-jwt', user })

      const store = useAuthStore()
      await store.loginWithApple('apple-identity-token')

      expect(store.token).toBe('new-jwt')
      expect(store.user).toEqual(user)
      expect(store.isAuthenticated).toBe(true)
    })

    it('persists token and user to storage on success', async () => {
      const user = { _id: 'u1', uid: 'u_abc', account_level: 'BASIC' as const, identities: {} }
      vi.mocked(api.call).mockResolvedValue({ token: 'new-jwt', user })

      const store = useAuthStore()
      await store.loginWithApple('apple-identity-token')

      expect(mockUni.setStorageSync).toHaveBeenCalledWith('auth_token', 'new-jwt')
      expect(mockUni.setStorageSync).toHaveBeenCalledWith('auth_user', user)
    })

    it('calls user.loginWithApple action with identityToken', async () => {
      vi.mocked(api.call).mockResolvedValue({ token: 'jwt', user: null })

      const store = useAuthStore()
      await store.loginWithApple('my-identity-token', { givenName: 'John', familyName: 'Doe' })

      expect(api.call).toHaveBeenCalledWith('user.loginWithApple', {
        identityToken: 'my-identity-token',
        fullName: { givenName: 'John', familyName: 'Doe' },
      })
    })

    it('sets isLoading false after success', async () => {
      vi.mocked(api.call).mockResolvedValue({ token: 'jwt', user: null })
      const store = useAuthStore()
      await store.loginWithApple('token')
      expect(store.isLoading).toBe(false)
    })

    it('sets isLoading false after error and rethrows', async () => {
      vi.mocked(api.call).mockRejectedValue(new Error('Network error'))
      const store = useAuthStore()
      await expect(store.loginWithApple('bad-token')).rejects.toThrow('Network error')
      expect(store.isLoading).toBe(false)
    })
  })

  describe('logout()', () => {
    it('clears token, user and storage', () => {
      const store = useAuthStore()
      store.token = 'some-token'
      store.user = { _id: 'u1', uid: 'u_abc', account_level: 'BASIC', identities: {} }

      store.logout()

      expect(store.token).toBe('')
      expect(store.user).toBeNull()
      expect(store.isAuthenticated).toBe(false)
      expect(mockUni.removeStorageSync).toHaveBeenCalledWith('auth_token')
      expect(mockUni.removeStorageSync).toHaveBeenCalledWith('auth_user')
    })
  })
})
