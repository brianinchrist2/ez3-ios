/**
 * API 响应格式定义
 * 后端统一返回 { success, data, errCode, errMsg }
 */

export interface ApiResponse<T = any> {
  success: boolean
  data?: T
  errCode?: string
  errMsg?: string
}

export class ApiError extends Error {
  constructor(
    public code: string,
    public message: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export class NetworkError extends Error {
  constructor(public message: string) {
    super(message)
    this.name = 'NetworkError'
  }
}
