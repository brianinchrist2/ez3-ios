import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { api } from '@/services/api'
import type { User } from '@/types/models/user'
import type { LoginResponse } from '@/types/api/auth'

interface AppleFullName {
  givenName?: string | null
  familyName?: string | null
}

export const useAuthStore = defineStore('auth', () => {
  const token = ref('')
  const user = ref<User | null>(null)
  const isLoading = ref(false)

  const isAuthenticated = computed(() => !!token.value)

  const restore = () => {
    const storedToken = uni.getStorageSync('auth_token') as string
    const storedUser = uni.getStorageSync('auth_user') as User | null
    if (storedToken) token.value = storedToken
    if (storedUser) user.value = storedUser
  }

  const loginWithApple = async (identityToken: string, fullName?: AppleFullName) => {
    isLoading.value = true
    try {
      const resp = await api.call<LoginResponse>('user.loginWithApple', {
        identityToken,
        ...(fullName ? { fullName } : {}),
      })
      token.value = resp.token ?? ''
      user.value = resp.user ?? null
      uni.setStorageSync('auth_token', token.value)
      uni.setStorageSync('auth_user', user.value)
    } finally {
      isLoading.value = false
    }
  }

  const logout = () => {
    token.value = ''
    user.value = null
    uni.removeStorageSync('auth_token')
    uni.removeStorageSync('auth_user')
  }

  return { token, user, isLoading, isAuthenticated, restore, loginWithApple, logout }
})
