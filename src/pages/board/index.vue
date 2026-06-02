<template>
  <view class="board-page">
    <view class="toolbar">
      <text class="page-title">战术板</text>
    </view>

    <view v-if="isLoading" class="loading-state">
      <text>加载中...</text>
    </view>

    <view v-else-if="tactics.length === 0" class="empty-state">
      <text class="empty-icon">📋</text>
      <text class="empty-text">还没有战术</text>
      <text class="empty-hint">点击右下角 + 创建第一个战术</text>
    </view>

    <scroll-view v-else scroll-y class="tactic-grid" :class="{ 'two-col': isIpad }">
      <view
        v-for="tactic in tactics"
        :key="tactic._id"
        class="tactic-card"
        @click="openTactic(tactic._id)"
      >
        <view class="card-thumb">
          <image
            v-if="tactic.thumbnailUrl"
            :src="tactic.thumbnailUrl"
            class="thumb-img"
            mode="aspectFill"
          />
          <view v-else class="thumb-placeholder">
            <text>⚽</text>
          </view>
        </view>
        <view class="card-info">
          <text class="card-name">{{ tactic.name }}</text>
          <text class="card-sport">{{ tactic.sport || '足球' }}</text>
          <text class="card-time">{{ formatTime(tactic.updateTime) }}</text>
        </view>
      </view>
    </scroll-view>
  </view>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useAppStore } from '@/stores/app'
import { api } from '@/services/api'
import type { TacticSummary } from '@/types/models/tactic'
import type { GetTacticsResponse } from '@/types/api/tactic'

const appStore = useAppStore()
const tactics = ref<TacticSummary[]>([])
const isLoading = ref(false)
const isIpad = ref(appStore.isIpad)

const formatTime = (time?: number | string): string => {
  if (!time) return ''
  const d = new Date(time)
  return `${d.getMonth() + 1}/${d.getDate()}`
}

const openTactic = (id: string) => {
  uni.navigateTo({ url: `/pages/tactic-detail/index?id=${id}` })
}

onMounted(async () => {
  isLoading.value = true
  try {
    const resp = await api.call<GetTacticsResponse>('tactic.getTactics', { limit: 50 })
    tactics.value = resp.data ?? []
  } catch {
    // show empty state on error
  } finally {
    isLoading.value = false
  }
})
</script>

<style scoped>
.board-page {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  background-color: #f5f5f5;
}

.toolbar {
  background-color: #fff;
  padding: 16px;
  border-bottom: 1px solid #eee;
}

.page-title {
  font-size: 20px;
  font-weight: bold;
  color: #222;
}

.loading-state,
.empty-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 60px 20px;
}

.empty-icon {
  font-size: 48px;
}

.empty-text {
  font-size: 18px;
  font-weight: bold;
  color: #333;
}

.empty-hint {
  font-size: 13px;
  color: #aaa;
}

.tactic-grid {
  flex: 1;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.tactic-grid.two-col {
  flex-direction: row;
  flex-wrap: wrap;
  align-content: flex-start;
}

.tactic-card {
  background-color: #fff;
  border-radius: 12px;
  overflow: hidden;
  display: flex;
  flex-direction: row;
  align-items: center;
}

.two-col .tactic-card {
  width: calc(50% - 6px);
  flex-direction: column;
}

.card-thumb {
  width: 80px;
  height: 60px;
  flex-shrink: 0;
}

.two-col .card-thumb {
  width: 100%;
  height: 120px;
}

.thumb-img {
  width: 100%;
  height: 100%;
}

.thumb-placeholder {
  width: 100%;
  height: 100%;
  background-color: #eee;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 24px;
}

.card-info {
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  flex: 1;
}

.card-name {
  font-size: 14px;
  font-weight: 600;
  color: #222;
}

.card-sport {
  font-size: 12px;
  color: #3cc51f;
}

.card-time {
  font-size: 11px;
  color: #bbb;
}
</style>
