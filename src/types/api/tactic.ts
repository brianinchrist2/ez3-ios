import type { Tactic, TacticSummary, SportType } from '../models/tactic'
import type { Folder } from '../models/folder'

export interface GetTacticsResponse {
  success: boolean
  data: TacticSummary[]
  folders: Folder[]
  errCode?: string
  errMsg?: string
}

export interface CreateTacticPayload {
  name: string
  sport?: SportType
  sceneData?: string
  thumbnailUrl?: string
  folderId?: string
}

export interface UpdateTacticPayload {
  tacticId: string
  name?: string
  sceneData?: string
  thumbnailUrl?: string
  folderId?: string
}

export interface GetTacticDetailResponse {
  success: boolean
  data?: Tactic
  errCode?: string
  errMsg?: string
}
