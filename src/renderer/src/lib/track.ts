import type { LocalTrack, PlaylistTrack, Track } from '@shared/types'

export function isLocalVideoId(videoId: string): boolean {
  return videoId.startsWith('local:') || videoId.startsWith('content:') || videoId.startsWith('file:') || videoId.startsWith('/')
}

export function localTrackToTrack(local: LocalTrack): Track {
  return {
    videoId: local.id,
    title: local.title,
    artist: local.artist,
    album: local.album,
    durationSec: local.durationSec,
    artworkPath: local.artworkPath,
    isLocal: true,
    localPath: local.path,
    type: 'song'
  }
}

export function playlistTrackToTrack(pt: PlaylistTrack, localById?: Map<string, LocalTrack>): Track {
  const local = localById?.get(pt.videoId)
  return {
    videoId: pt.videoId,
    title: pt.title,
    artist: pt.artist,
    thumbnailUrl: pt.thumbnailUrl || undefined,
    artworkPath: local?.artworkPath ?? undefined,
    album: local?.album ?? null,
    durationSec: pt.durationSec ?? local?.durationSec ?? null,
    isLocal: isLocalVideoId(pt.videoId),
    localPath: local?.path ?? null,
    type: 'song'
  }
}

export function trackKey(track: Track): string {
  return `${track.videoId}`
}
