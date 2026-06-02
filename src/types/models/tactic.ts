export type SportType = 'football' | 'basketball' | 'volleyball' | 'futsal' | 'rugby' | string

export interface Player {
  id: string
  x: number
  y: number
  number?: number
  name?: string
  color?: string
  team?: 'home' | 'away'
}

export interface Route {
  playerId: string
  points: Array<{ x: number; y: number }>
  type?: 'run' | 'pass' | 'dribble' | string
}

export interface DrawElement {
  id: string
  type: string
  data: Record<string, unknown>
}

export interface SceneData {
  players?: Player[]
  routes?: Route[]
  elements?: DrawElement[]
  background?: string
  width?: number
  height?: number
}

export interface Tactic {
  _id: string
  userId: string
  name: string
  sport?: SportType
  sceneData?: SceneData | string
  thumbnailUrl?: string
  folderId?: string
  linkId?: string
  isLink?: boolean
  isExpired?: boolean
  allowCopy?: boolean
  originalOwnerId?: string
  deletedAt?: string | null
  createTime?: number | string
  updateTime?: number | string
}

export interface TacticSummary {
  _id: string
  name: string
  sport?: SportType
  thumbnailUrl?: string
  folderId?: string
  isLink?: boolean
  updateTime?: number | string
}
