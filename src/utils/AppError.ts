import type { ErrorCode } from '../constants/error-codes'

export class AppError extends Error {
  errCode: string
  errMsg: string
  status: number

  constructor(errCode: ErrorCode | string, errMsg: string | null = null, status = 400) {
    super(errMsg || errCode)
    this.errCode = errCode
    this.errMsg = errMsg || errCode
    this.status = status
    this.name = 'AppError'
  }
}
