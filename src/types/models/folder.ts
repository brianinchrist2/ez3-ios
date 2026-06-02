export interface Folder {
  _id: string
  userId: string
  name: string
  parentId?: string | null
  folders?: string[]
  tactics?: string[]
  isRoot?: boolean
  deletedAt?: string | null
  createTime?: number | string
  updateTime?: number | string
}
