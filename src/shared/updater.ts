export type UpdateState = 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error'

export interface UpdateStatus {
  state: UpdateState
  version?: string
  percent?: number
  message?: string
}

export interface ReleaseInfo {
  tagName: string
  name: string
  htmlUrl: string
  publishedAt: string
  body: string
}
