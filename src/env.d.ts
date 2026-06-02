/// <reference types="vite/client" />

// uni-app global runtime API — injected by the uni-app compiler at runtime
declare const uni: {
  request: (options: {
    url: string
    method?: string
    data?: unknown
    header?: Record<string, string>
    success?: (res: { data: unknown; statusCode?: number }) => void
    fail?: (err: { errMsg?: string }) => void
  }) => void
  getStorageSync: (key: string) => unknown
  setStorageSync: (key: string, value: unknown) => void
  removeStorageSync: (key: string) => void
  getSystemInfoSync: () => { screenWidth: number; screenHeight: number; platform: string }
  login: (options: { provider?: string; success?: (res: unknown) => void; fail?: (err: unknown) => void }) => void
  navigateTo: (options: { url: string }) => void
  redirectTo: (options: { url: string }) => void
  switchTab: (options: { url: string }) => void
  showToast: (options: { title: string; icon?: string; duration?: number }) => void
  showLoading: (options: { title?: string }) => void
  hideLoading: () => void
}

declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<{}, {}, any>
  export default component
}

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL: string
  readonly VITE_APP_NAME: string
  readonly VITE_APP_VERSION: string
  readonly VITE_LOG_LEVEL: 'debug' | 'info' | 'warn' | 'error'
  readonly VITE_USE_MOCK: string
  readonly VITE_WECHAT_APP_ID: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
