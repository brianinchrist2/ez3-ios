import { AppError } from '@/utils/AppError'
import type { ApiResponse } from '@/types/api/common'

class NetworkError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NetworkError'
  }
}

class APIClient {
  private readonly baseUrl = import.meta.env.VITE_API_BASE_URL as string

  call<T>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
    const token = uni.getStorageSync('auth_token') as string | undefined

    return new Promise<T>((resolve, reject) => {
      const header: Record<string, string> = { 'Content-Type': 'application/json' }
      if (token) header['Authorization'] = `Bearer ${token}`

      uni.request({
        url: `${this.baseUrl}/api`,
        method: 'POST',
        data: { type: action, payload },
        header,
        success: (res: { data: unknown }) => {
          const body = res.data as ApiResponse<T>
          if (!body.success) {
            reject(new AppError(body.errCode || 'UNKNOWN_ERROR', body.errMsg || null))
            return
          }
          resolve(body.data as T)
        },
        fail: (err: { errMsg?: string }) => {
          reject(new NetworkError(err.errMsg || 'Network error'))
        },
      })
    })
  }
}

export const api = new APIClient()
export { NetworkError }
