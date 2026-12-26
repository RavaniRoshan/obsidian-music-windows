import type { SourceConfig, SourceKind } from './types'

export type AddonProtocol = 'REST' | 'OPENSUBSONIC' | 'JELLYFIN'

export interface AddonSetting {
  key: string
  defaultValue: string | null
  options: string[]
}

export interface AddonManifest {
  id: string
  name: string
  version: string
  resources: string[]
  settings: AddonSetting[]
  downloadsAllowed: boolean
  requiresLosslessOutput: boolean
  protocol: AddonProtocol
  capabilitiesLossless: boolean
  capabilitiesHiRes: boolean
  capabilitiesDolbyAtmos: boolean
}

export type MonochromeVerificationStatus = 'IDLE' | 'VERIFYING' | 'VERIFIED' | 'INTERACTIVE_REQUIRED' | 'ERROR'

export interface MonochromeSessionStatus {
  status: MonochromeVerificationStatus
  lastError: string | null
  hasSession: boolean
  expiresAtSec: number
}

export interface IdentifiedAddon {
  manifest: AddonManifest
  baseUrl: string
  config: SourceConfig
}

export interface SourcesSnapshot {
  configs: SourceConfig[]
  monochrome: MonochromeSessionStatus
  activePlaybackKinds: SourceKind[]
}

export interface SourceHealthResult {
  ok: boolean
  detail?: string
}

export const SOURCE_KIND_LABELS: Record<SourceKind, string> = {
  addon: 'Addon',
  monochrome: 'Native Lossless',
  jiosaavn: 'JioSaavn',
  youtube: 'YouTube Music'
}

export const SOURCE_KIND_DETAILS: Record<SourceKind, string> = {
  addon: 'An addon server you host or were given a link to. Searched and streamed over plain HTTP.',
  monochrome: 'Native Hi-Res & Lossless FLAC streams with automatic best-available fallback.',
  jiosaavn: 'Optional JioSaavn streams up to 320kbps AAC/MP4. Catalogue matching can select the wrong song.',
  youtube: 'The full catalogue, at Opus up to about 171 kbps.'
}
