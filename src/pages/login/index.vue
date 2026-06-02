<template>
  <view class="login-page">
    <view class="logo-area">
      <image class="logo" src="/static/images/logo.png" mode="aspectFit" />
      <text class="app-name">EndZone</text>
      <text class="tagline">战术板 · 团队协作</text>
    </view>

    <view class="action-area">
      <button
        class="apple-btn"
        :disabled="isLoading"
        @click="handleAppleLogin"
      >
        <text class="apple-icon">🍎</text>
        <text>{{ isLoading ? '登录中...' : '使用 Apple 登录' }}</text>
      </button>

      <text v-if="errorMsg" class="error-text">{{ errorMsg }}</text>
    </view>
  </view>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
const isLoading = ref(false)
const errorMsg = ref('')

const handleAppleLogin = async () => {
  isLoading.value = true
  errorMsg.value = ''

  try {
    const loginResult: {
      code?: string
      appleInfo?: { identityToken?: string; fullName?: { givenName?: string; familyName?: string } }
    } = await new Promise((resolve, reject) => {
      uni.login({
        provider: 'apple',
        success: resolve,
        fail: reject,
      })
    })

    const identityToken = loginResult.appleInfo?.identityToken
    if (!identityToken) throw new Error('Apple 登录未返回 identityToken')

    await auth.loginWithApple(identityToken, loginResult.appleInfo?.fullName)

    uni.switchTab({ url: '/pages/index/index' })
  } catch (e: unknown) {
    const err = e as { errMsg?: string; message?: string }
    if (err.errMsg?.includes('cancel')) {
      errorMsg.value = ''
    } else {
      errorMsg.value = err.message || err.errMsg || '登录失败，请重试'
    }
  } finally {
    isLoading.value = false
  }
}
</script>

<style scoped>
.login-page {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  height: 100vh;
  background-color: #111;
  padding: 80px 40px 60px;
  box-sizing: border-box;
}

.logo-area {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}

.logo {
  width: 80px;
  height: 80px;
}

.app-name {
  font-size: 32px;
  font-weight: bold;
  color: #fff;
  letter-spacing: 2px;
}

.tagline {
  font-size: 14px;
  color: #888;
}

.action-area {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
  width: 100%;
}

.apple-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  width: 100%;
  max-width: 340px;
  height: 50px;
  background-color: #fff;
  color: #000;
  font-size: 16px;
  font-weight: 600;
  border-radius: 12px;
  border: none;
}

.apple-btn[disabled] {
  opacity: 0.6;
}

.apple-icon {
  font-size: 20px;
}

.error-text {
  font-size: 13px;
  color: #ff4d4f;
  text-align: center;
}
</style>
