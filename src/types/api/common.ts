export interface ApiResponse<T = unknown> {
  success: boolean
  data?: T
  errCode?: string
  errMsg?: string
}

export interface PaginatedResponse<T> {
  success: boolean
  data: T[]
  total?: number
  hasMore?: boolean
  errCode?: string
  errMsg?: string
}
