import type { Track } from '../../shared/types'
import type { SpotifyImportResult } from '../../shared/downloads'
import { log } from '../logging/logger'
import { addTracks, createPlaylist } from '../db/repositories/playlists'
import { queries, ranked, type TrackTarget } from '../sources/TrackMatcher'
import { searchYouTubeMusic } from '../sources/youtube/YouTubeMusicClient'
import type { SourceCandidate } from '../sources/types'
import { parseSpotifyTarget, resolveSpotifyTarget, scrapeSpotify, type ScrapedTrack } from './SpotifyScraper'

const TAG = 'SpotifyImporter'

export type { SpotifyImportResult, SpotifyPlaylistImportResult, SpotifyTrackImportResult } from '../../shared/downloads'

function toTarget(t: ScrapedTrack): TrackTarget {
  return {
    title: t.title,
    artist: t.allArtists || t.artist,
    durationSec: t.durationSec > 0 ? t.durationSec : null,
    album: t.album || null
  }
}

/** Finds the best YouTube Music match for a scraped Spotify track. */
export async function matchSpotifyTrackToYouTube(t: ScrapedTrack): Promise<Track | null> {
  const target = toTarget(t)
  const qs = queries(target)
  const primaryQuery = qs[0] || `${t.title} ${t.artist}`.trim()
  const res = await searchYouTubeMusic(primaryQuery, 'song')
  if (!res.songs.length) return null
  const candidates: SourceCandidate[] = res.songs.map((s) => ({
    trackId: s.videoId,
    title: s.title,
    artist: s.artist,
    album: s.album ?? null,
    durationSec: s.durationSec ?? null,
    thumbnailUrl: s.thumbnailUrl ?? null
  }))
  const best = ranked(candidates, target, false)[0]
  if (!best) return null
  const found = res.songs.find((s) => s.videoId === best.trackId)
  if (!found) return null
  return {
    ...found,
    album: found.album ?? t.album ?? null,
    type: 'song'
  }
}

/** Imports a Spotify playlist / album (matched to YouTube Music) or resolves a single track. */
export async function importSpotifyLink(rawInput: string): Promise<SpotifyImportResult> {
  let target = await resolveSpotifyTarget(rawInput)
  if (!target && rawInput.trim().length === 22 && /^[a-zA-Z0-9]+$/.test(rawInput.trim())) {
    target = parseSpotifyTarget(`playlist:${rawInput.trim()}`) ?? null
    if (!target) {
      target = { type: 'playlist', id: rawInput.trim(), canonicalUrl: `https://open.spotify.com/playlist/${rawInput.trim()}` }
    }
  }
  if (!target) throw new Error('Could not extract a valid Spotify Playlist, Album, or Track link')

  log.info(TAG, `Scraping Spotify ${target.type} ${target.id}`)
  const scraped = await scrapeSpotify(target)
  const tracks = scraped.tracks.filter((t) => !t.unavailable)
  if (tracks.length === 0) throw new Error('No playable tracks found in that Spotify link')

  if (target.type === 'track') {
    const match = await matchSpotifyTrackToYouTube(tracks[0])
    if (!match) throw new Error('Could not find this track on YouTube Music')
    return { kind: 'track', track: match }
  }

  // Match tracks with up to 3 parallel searches
  const matched: (Track | null)[] = new Array(tracks.length).fill(null)
  let cursor = 0
  const worker = async (): Promise<void> => {
    while (true) {
      const i = cursor++
      if (i >= tracks.length) return
      try {
        matched[i] = await matchSpotifyTrackToYouTube(tracks[i])
      } catch (error) {
        log.warn(TAG, `Match failed for "${tracks[i].title}": ${error instanceof Error ? error.message : String(error)}`)
        matched[i] = null
      }
    }
  }
  await Promise.all([worker(), worker(), worker()])

  const ordered = matched.filter((t): t is Track => t != null)
  const skipped = tracks.length - ordered.length
  if (ordered.length === 0) throw new Error('Could not match any of the Spotify tracks on YouTube Music')

  const playlistId = createPlaylist(scraped.title || 'Spotify Playlist', {
    spotifyPlaylistId: `spotify:${target.type}:${target.id}`,
    coverArtUrl: scraped.coverArtUrl
  })
  addTracks(
    playlistId,
    ordered.map((t) => ({ videoId: t.videoId, title: t.title, artist: t.artist, thumbnailUrl: t.thumbnailUrl ?? '', durationSec: t.durationSec ?? null }))
  )
  log.info(TAG, `Imported Spotify playlist "${scraped.title}": ${ordered.length}/${tracks.length} matched`)
  return { kind: 'playlist', playlistId, name: scraped.title, total: tracks.length, matched: ordered.length, skipped }
}
