import type { SourceKind, StreamFormat } from '../../shared/types'
import type { SourceHealthResult } from '../../shared/sources'

export type { SourceHealthResult }

/** A candidate track returned from a source search (mirrors MusicSource.kt). */
export interface SourceCandidate {
  trackId: string
  title: string
  artist: string
  album?: string | null
  durationSec?: number | null
  durationText?: string | null
  thumbnailUrl?: string | null
  format?: string | null
  isLossless?: boolean
  isDolbyAtmos?: boolean
  isExplicit?: boolean | null
  sourceQuality?: string
  isrc?: string | null
}

/** Audio quality request (mirrors the StreamRequest sealed interface). */
export type StreamRequest =
  | { kind: 'lossless'; wantsDolbyAtmos: boolean }
  | { kind: 'capped'; maxKbps: number; wantsDolbyAtmos: boolean }
  | { kind: 'best'; wantsDolbyAtmos: boolean }

export const requestTier = (request: StreamRequest): 'lossless' | 'high' | 'medium' | 'low' => {
  if (request.kind === 'lossless') return 'lossless'
  if (request.kind === 'best') return 'high'
  return request.maxKbps <= 128 ? 'low' : 'medium'
}

/** A resolved stream ready to be proxied (mirrors SourceStream). */
export interface SourceStream {
  url: string
  format: StreamFormat
  headers: Record<string, string>
  belowRequest?: boolean
  durationSec?: number | null
  sourceConfigId?: string | null
}

/** A music source able to search a catalogue and resolve playable streams (mirrors MusicSource). */
export interface MusicSource {
  configId: string
  kind: SourceKind
  displayName: string
  health(): Promise<SourceHealthResult>
  search(query: string, limit?: number, request?: StreamRequest): Promise<SourceCandidate[]>
  stream(trackId: string, request: StreamRequest): Promise<SourceStream | null>
}
