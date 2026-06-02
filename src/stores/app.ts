import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

export const useAppStore = defineStore('app', () => {
  const isLoading = ref(false)
  const errorMessage = ref<string | null>(null)
  const isIpad = ref(false)

  const isError = computed(() => !!errorMessage.value)

  const init = () => {
    // 初始化应用
    const info = uni.getSystemInfoSync()
    isIpad.value = info.screenWidth >= 600
  }

  const setLoading = (value: boolean) => {
    isLoading.value = value
  }

  const setError = (message: string | null) => {
    errorMessage.value = message
  }

  const clearError = () => {
    errorMessage.value = null
  }

  return {
    isLoading,
    errorMessage,
    isIpad,
    isError,
    init,
    setLoading,
    setError,
    clearError,
  }
})
