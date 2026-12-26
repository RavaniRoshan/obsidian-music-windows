import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Download, Heart, ImageDown, ListMusic, ListPlus, Play, Radio, User, X } from 'lucide-react'
import type { LyricsLine, Track } from '@shared/types'
import type { BestPartStart } from '@shared/bestPart'
import { activeLineIndex } from '@shared/lyricsModels'
import { api } from '../api/obsidian'
import { useAppStore } from '../stores/appStore'
import { useLibraryStore } from '../stores/libraryStore'
import { useDownloadStore } from '../stores/downloadStore'
import { usePlayerStore } from '../stores/playerStore'
import { Artwork } from './Artwork'
import { Spinner } from './ui'
import { classNames, formatSeconds, formatTime } from '../lib/format'
import { playTracks, toggleTrackLike } from '../lib/actions'
import { buildStoryCardDataUrl } from '../lib/storyCard'
import { useAddToPlaylistDialog } from '../hooks/useAddToPlaylistDialog'

interface CardData {
  bestPart?: BestPartStart
  lyricLines?: string[]
  loadingBestPart?: boolean
  loadingLyrics?: boolean
}

function pickPreviewLines(lines: LyricsLine[], startMs: number): string[] {
  const nonEmpty = lines.filter((l) => l.text.trim().length > 0)
  if (nonEmpty.length === 0) return []
  let idx = activeLineIndex(nonEmpty, startMs)
  if (idx < 0) idx = 0
  return nonEmpty.slice(idx, idx + 3).map((l) => l.text.trim())
}

export function DiscoveryReel({ tracks, onNotInterested }: { tracks: Track[]; onNotInterested: (track: Track) => void }) {
  const pushToast = useAppStore((s) => s.pushToast)
  const likedIds = useLibraryStore((s) => s.likedIds)
  const refreshPlaylists = useLibraryStore((s) => s.refreshPlaylists)
  const addToQueue = usePlayerStore((s) => s.addToQueue)
  const currentTrack = usePlayerStore((s) => s.currentTrack)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const { openFor: openAddToPlaylist, dialog: addToPlaylistDialog } = useAddToPlaylistDialog()

  const containerRef = useRef<HTMLDivElement | null>(null)
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  const [cards, setCards] = useState<Record<string, CardData>>({})
  const [activeIndex, setActiveIndex] = useState(0)
  const requested = useRef<Set<string>>(new Set())
  const tracksKey = useMemo(() => tracks.map((t) => t.videoId).join(','), [tracks])

  const loadCardData = useCallback(
    async (track: Track): Promise<void> => {
      if (!track.videoId || requested.current.has(track.videoId)) return
      requested.current.add(track.videoId)
      setCards((prev) => ({ ...prev, [track.videoId]: { ...prev[track.videoId], loadingBestPart: true, loadingLyrics: true } }))

      // Best part: heatmap → lyrics chorus → fallback
      let bestPart: BestPartStart | undefined
      try {
        bestPart = await api.yt.bestPart(track)
        setCards((prev) => ({ ...prev, [track.videoId]: { ...prev[track.videoId], bestPart, loadingBestPart: false } }))
      } catch {
        setCards((prev) => ({ ...prev, [track.videoId]: { ...prev[track.videoId], loadingBestPart: false } }))
      }

      // Lyric preview around the best part
      try {
        const lyricsRes = await api.lyrics.fetch(track)
        const lines = lyricsRes.result?.lines ?? []
        const startMs = bestPart?.startMs ?? 0
        const preview = pickPreviewLines(lines, startMs)
        setCards((prev) => ({ ...prev, [track.videoId]: { ...prev[track.videoId], lyricLines: preview, loadingLyrics: false } }))
      } catch {
        setCards((prev) => ({ ...prev, [track.videoId]: { ...prev[track.videoId], lyricLines: [], loadingLyrics: false } }))
      }
    },
    []
  )

  // Load the active card (and the next one as a prefetch)
  useEffect(() => {
    const t = tracks[activeIndex]
    if (t) void loadCardData(t)
    const next = tracks[activeIndex + 1]
    if (next) void loadCardData(next)
  }, [activeIndex, tracks, loadCardData])

  // Track which card is centered in the reel using an IntersectionObserver
  useEffect(() => {
    const root = containerRef.current
    if (!root) return
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            const idx = Number((entry.target as HTMLElement).dataset.reelIndex ?? '0')
            if (Number.isFinite(idx)) setActiveIndex(idx)
          }
        }
      },
      { root, threshold: [0.6] }
    )
    for (const el of cardRefs.current.values()) observer.observe(el)
    return () => observer.disconnect()
  }, [tracksKey])

  const onPlayFromBestPart = async (track: Track, index: number): Promise<void> => {
    setActiveIndex(index)
    let startMs = cards[track.videoId]?.bestPart?.startMs
    if (startMs === undefined) {
      try {
        const res = await api.yt.bestPart(track)
        startMs = res.startMs
        setCards((prev) => ({ ...prev, [track.videoId]: { ...prev[track.videoId], bestPart: res, loadingBestPart: false } }))
      } catch {
        startMs = 0
      }
    }
    await playTracks([track], 0, { sourceType: 'DISCOVER', sourceId: 'reel' })
    if (startMs && startMs > 500) {
      usePlayerStore.getState().seek(startMs)
    }
  }

  const onSaveStory = async (track: Track): Promise<void> => {
    try {
      const lines = cards[track.videoId]?.lyricLines ?? []
      const dataUrl = await buildStoryCardDataUrl(track, lines)
      const saved = await api.saveImage(dataUrl, `obsidian-story-${track.videoId}.png`)
      if (saved) pushToast(`Story card saved to ${saved}`, 'success')
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  const onDownloadTrack = (track: Track): void => {
    void useDownloadStore.getState().enqueue({
      videoId: track.videoId,
      title: track.title,
      artist: track.artist,
      album: track.album ?? null,
      thumbnailUrl: track.thumbnailUrl ?? null,
      durationSec: track.durationSec ?? null,
      playlistName: 'Downloads'
    })
  }

  const onOpenArtist = async (track: Track): Promise<void> => {
    try {
      const artist = await api.yt.resolveArtist(track.artist)
      if (artist) useAppStore.getState().navigate({ name: 'artist', browseId: artist.videoId })
      else pushToast(`Could not find "${track.artist}" on YouTube Music`, 'error')
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  const onLike = async (track: Track): Promise<void> => {
    await toggleTrackLike(track)
    await refreshPlaylists().catch(() => undefined)
  }

  if (tracks.length === 0) {
    return <div className="py-16 text-center text-[13px] text-[var(--text-muted)]">No recommendations available.</div>
  }

  return (
    <>
      <div
        ref={containerRef}
        data-testid="discovery-reel"
        className="flex max-h-[calc(100vh-250px)] flex-col gap-4 overflow-y-auto snap-y snap-mandatory pr-1"
      >
        {tracks.map((track, index) => {
          const card = cards[track.videoId]
          const liked = likedIds.has(track.videoId)
          const active = index === activeIndex
          const isCurrent = currentTrack?.videoId === track.videoId
          return (
            <div
              key={`${track.videoId}-${index}`}
              data-reel-index={index}
              ref={(el) => {
                if (el) cardRefs.current.set(track.videoId, el)
                else cardRefs.current.delete(track.videoId)
              }}
              className={classNames(
                'snap-start relative flex min-h-[540px] shrink-0 flex-col overflow-hidden rounded-[28px] border p-6',
                active ? 'border-[var(--accent)]/40' : 'border-[var(--border)]'
              )}
            >
              {/* Blurred artwork backdrop */}
              <div className="pointer-events-none absolute inset-0 -z-0">
                <Artwork track={track} className="h-full w-full scale-125 opacity-30 blur-[70px]" iconSize={64} />
                <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-black/65 to-black/95" />
              </div>

              <div className="relative flex flex-1 flex-col gap-4">
                <div className="flex items-center justify-between text-[11px] uppercase tracking-[0.2em] text-[var(--accent)]">
                  <span className="inline-flex items-center gap-1.5">
                    <Radio size={13} /> For you · {index + 1}/{tracks.length}
                  </span>
                  <span className="text-[var(--text-muted)]">{formatSeconds(track.durationSec)}</span>
                </div>

                <div className="flex items-center gap-5">
                  <button
                    type="button"
                    title={`Play from best part: ${track.title}`}
                    onClick={() => void onPlayFromBestPart(track, index)}
                    className="group relative shrink-0"
                  >
                    <Artwork track={track} className="h-[180px] w-[180px] rounded-3xl shadow-2xl" iconSize={44} />
                    <span className="absolute inset-0 flex items-center justify-center rounded-3xl bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                      <Play size={38} className="fill-white text-white" />
                    </span>
                    {isCurrent ? (
                      <span className="absolute bottom-2 left-2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--accent-light)]">
                        {isPlaying ? 'Playing' : 'Paused'}
                      </span>
                    ) : null}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[26px] font-bold leading-tight" style={{ fontFamily: 'var(--font-display)' }}>
                      {track.title}
                    </div>
                    <div className="mt-1 truncate text-[15px] text-[var(--text-secondary)]">{track.artist}</div>
                    {track.album ? <div className="mt-0.5 truncate text-[12.5px] text-[var(--text-muted)]">{track.album}</div> : null}
                    <div className="mt-3 inline-flex items-center gap-2 rounded-full bg-white/6 px-3 py-1 text-[11.5px] text-[var(--text-secondary)]">
                      {card?.loadingBestPart ? (
                        <>
                          <Spinner size={12} /> Finding best part…
                        </>
                      ) : card?.bestPart ? (
                        <>
                          <Play size={11} className="fill-current text-[var(--accent)]" /> Best part at {formatTime(card.bestPart.startMs)} ·{' '}
                          {card.bestPart.source === 'HEATMAP' ? 'most replayed' : card.bestPart.source === 'LYRICS' ? 'chorus' : 'suggested'}
                        </>
                      ) : (
                        'Best part unknown'
                      )}
                    </div>
                  </div>
                </div>

                {/* Lyric preview */}
                <div className="min-h-[86px] rounded-2xl border border-white/8 bg-black/30 px-5 py-4">
                  {card?.loadingLyrics ? (
                    <div className="flex items-center gap-2 text-[12.5px] text-[var(--text-muted)]">
                      <Spinner size={13} /> Loading lyrics…
                    </div>
                  ) : card?.lyricLines && card.lyricLines.length > 0 ? (
                    <div className="flex flex-col gap-1">
                      {card.lyricLines.map((line, i) => (
                        <div
                          key={i}
                          className={classNames(
                            'truncate',
                            i === 0 ? 'text-[18px] font-semibold text-white' : i === 1 ? 'text-[15px] text-[var(--text-secondary)]' : 'text-[13px] text-[var(--text-muted)]'
                          )}
                        >
                          {line}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-[12.5px] text-[var(--text-muted)]">No lyrics preview available for this track.</div>
                  )}
                </div>

                {/* Actions */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void onPlayFromBestPart(track, index)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-[12.5px] font-semibold text-black hover:opacity-90"
                  >
                    <Play size={14} className="fill-current" /> Play best part
                  </button>
                  <button
                    type="button"
                    title={`${liked ? 'Unlike' : 'Like'} ${track.title}`}
                    onClick={() => void onLike(track)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-white/14"
                  >
                    <Heart size={14} className={liked ? 'fill-[#ff5c7a] text-[#ff5c7a]' : ''} /> {liked ? 'Liked' : 'Like'}
                  </button>
                  <button
                    type="button"
                    title={`Add ${track.title} to playlist`}
                    onClick={() => openAddToPlaylist(track)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-white/14"
                  >
                    <ListPlus size={14} /> Playlist
                  </button>
                  <button
                    type="button"
                    title={`Queue ${track.title}`}
                    onClick={() => {
                      addToQueue(track)
                      pushToast('Added to queue', 'success')
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-white/14"
                  >
                    <ListMusic size={14} /> Queue
                  </button>
                  <button
                    type="button"
                    title={`Download ${track.title}`}
                    onClick={() => onDownloadTrack(track)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-white/14"
                  >
                    <Download size={14} /> Download
                  </button>
                  <button
                    type="button"
                    title={`Open artist ${track.artist}`}
                    onClick={() => void onOpenArtist(track)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-white/14"
                  >
                    <User size={14} /> Artist
                  </button>
                  <button
                    type="button"
                    title={`Save story card for ${track.title}`}
                    onClick={() => void onSaveStory(track)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-white/14"
                  >
                    <ImageDown size={14} /> Story card
                  </button>
                  <button
                    type="button"
                    title="Not interested"
                    onClick={() => onNotInterested(track)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-[#ff8a8c] hover:bg-[#ff4d4f]/15"
                  >
                    <X size={14} /> Not interested
                  </button>
                </div>
              </div>
            </div>
          )
        })}
      </div>
      {addToPlaylistDialog}
    </>
  )
}
