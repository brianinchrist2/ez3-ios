export type FeedbackStatus = 'pending' | 'processing' | 'resolved' | 'closed'

export interface Feedback {
  _id: string
  userId: string
  content: string
  images?: string[]
  status?: FeedbackStatus
  adminReply?: string
  createTime?: number | string
  updateTime?: number | string
}
