<template>
  <view class="home">
    <view class="header">
      <view class="user-info">
        <image
          v-if="auth.user?.avatar"
          :src="auth.user.avatar"
          class="avatar"
          mode="aspectFill"
        />
        <view v-else class="avatar-placeholder">
          <text>{{ avatarInitial }}</text>
        </view>
        <view class="user-text">
          <text class="nickname">{{ auth.user?.nickname || auth.user?.uid || '用户' }}</text>
          <text class="level">{{ auth.user?.account_level || 'BASIC' }}</text>
        </view>
      </view>
    </view>

    <view class="quick-stats">
      <view class="stat-card" @click="goToBoard">
        <text class="stat-num">{{ tacticCount }}</text>
        <text class="stat-label">战术</text>
      </view>
      <view class="stat-card" @click="goToTeam">
        <text class="stat-num">{{ teamCount }}</text>
        <text class="stat-label">团队</text>
      </view>
    </view>

    <view class="section">
      <view class="section-header">
        <text class="section-title">最近战术</text>
        <text class="see-all" @click="goToBoard">查看全部</text>
      </view>
      <view v-if="recentTactics.length === 0" class="empty-state">
        <text>还没有战术，去创建一个吧</text>
      </view>
      <view v-else class="tactic-list">
        <view
          v-for="tactic in recentTactics"
          :key="tactic._id"
          class="tactic-card"
        >
          <image
            v-if="tactic.thumbnailUrl"
            :src="tactic.thumbnailUrl"
            class="tactic-thumb"
            mode="aspectFill"
          />
          <view v-else class="tactic-thumb-placeholder" />
          <text class="tactic-name">{{ tactic.name }}</text>
        </view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { api } from '@/services/api'
import type { TacticSummary } from '@/types/models/tactic'
import type { GetTacticsResponse } from '@/types/api/tactic'

const auth = useAuthStore()
const recentTactics = ref<TacticSummary[]>([])
const tacticCount = ref(0)
const teamCount = ref(0)

const avatarInitial = computed(() => {
  const name = auth.user?.nickname || auth.user?.uid || '?'
  return name.charAt(0).toUpperCase()
})

const goToBoard = () => uni.switchTab({ url: '/pages/board/index' })
const goToTeam = () => uni.switchTab({ url: '/pages/team/index' })

onMounted(async () => {
  auth.restore()
  if (!auth.isAuthenticated) {
    uni.navigateTo({ url: '/pages/login/index' })
    return
  }

  try {
    const resp = await api.call<GetTacticsResponse>('tactic.getTactics', { limit: 3 })
    const tactics = resp.data ?? []
    recentTactics.value = tactics.slice(0, 3)
    tacticCount.value = tactics.length
  } catch {
    // silently ignore — user still sees the home page
  }
})
</script>

<style scoped>
.home {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  background-color: #f5f5f5;
}

.header {
  background-color: #fff;
  padding: 20px 16px 16px;
  border-bottom: 1px solid #eee;
}

.user-info {
  display: flex;
  align-items: center;
  gap: 12px;
}

.avatar {
  width: 48px;
  height: 48px;
  border-radius: 50%;
}

.avatar-placeholder {
  width: 48px;
  height: 48px;
  border-radius: 50%;
  background-color: #3cc51f;
  display: flex;
  align-items: center;
  justify-content: center;
}

.avatar-placeholder text {
  color: #fff;
  font-size: 20px;
  font-weight: bold;
}

.user-text {
  display: flex;
  flex-direction: column;
}

.nickname {
  font-size: 16px;
  font-weight: bold;
  color: #222;
}

.level {
  font-size: 12px;
  color: #888;
  margin-top: 2px;
}

.quick-stats {
  display: flex;
  gap: 12px;
  padding: 16px;
}

.stat-card {
  flex: 1;
  background-color: #fff;
  border-radius: 12px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

.stat-num {
  font-size: 28px;
  font-weight: bold;
  color: #222;
}

.stat-label {
  font-size: 12px;
  color: #888;
}

.section {
  padding: 0 16px 16px;
}

.section-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 0 8px;
}

.section-title {
  font-size: 16px;
  font-weight: bold;
  color: #222;
}

.see-all {
  font-size: 13px;
  color: #3cc51f;
}

.empty-state {
  background-color: #fff;
  border-radius: 12px;
  padding: 32px 16px;
  text-align: center;
  color: #aaa;
  font-size: 14px;
}

.tactic-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.tactic-card {
  background-color: #fff;
  border-radius: 12px;
  padding: 12px;
  display: flex;
  align-items: center;
  gap: 12px;
}

.tactic-thumb {
  width: 56px;
  height: 40px;
  border-radius: 6px;
}

.tactic-thumb-placeholder {
  width: 56px;
  height: 40px;
  border-radius: 6px;
  background-color: #eee;
}

.tactic-name {
  font-size: 14px;
  color: #333;
}
</style>
