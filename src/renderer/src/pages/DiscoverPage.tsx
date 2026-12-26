import { useCallback, useEffect, useState } from 'react'
import { Compass, Heart, ListMusic, Play, RefreshCw, Sparkles } from 'lucide-react'
import type { Track } from '@shared/types'
import type { DiscoverResult } from '@shared/youtube'
import { api } from '../api/obsidian'
import { useAppStore } from '../stores/appStore'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlayerStore } from '../stores/playerStore'
import { Artwork } from '../components/Artwork'
import { EmptyState, SectionTitle, Spinner } from '../components/ui'
import { DiscoveryReel } from '../components/DiscoveryReel'
import { enqueueTracks, playTracks, toggleTrackLike } from '../lib/actions'
import { classNames, formatSeconds } from '../lib/format'

const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/

export function DiscoverPage() {
  const pushToast = useAppStore((s) => s.pushToast)
  const likedIds = useLibraryStore((s) => s.likedIds)
  const currentTrack = usePlayerStore((s) => s.currentTrack)
  const isPlaying = usePlayerStore((s) => s.isPlaying)

  const [result, setResult] = useState<DiscoverResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [view, setView] = useState<'list' | 'reel'>('list')

  const load = useCallback(async (fromCurrent: boolean): Promise<void> => {
    setLoading(true)
    setError(null)
    try {
      const seed = fromCurrent ? usePlayerStore.getState().currentTrack : null
      const res = await api.yt.discover(
        seed && VIDEO_ID_REGEX.test(seed.videoId)
          ? {
              seedVideoId: seed.videoId,
              seedTitle: seed.title,
              seedArtist: seed.artist,
              seedThumbnailUrl: seed.thumbnailUrl ?? null,
              limit: 25
            }
          : { limit: 25 }
      )
      setResult(res)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load(false)
  }, [load])

  const tracks: Track[] = result?.tracks ?? []
  const canSeedFromCurrent = !!currentTrack && VIDEO_ID_REGEX.test(currentTrack.videoId)

  return (
    <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-6 px-8 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold" style={{ fontFamily: 'var(--font-display)' }}>
            Discover
          </h1>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
            Recommendations from YouTube Music around what you play.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canSeedFromCurrent ? (
            <button
              type="button"
              onClick={() => void load(true)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-white/14 disabled:opacity-40"
            >
              <Sparkles size={14} /> More like “{currentTrack?.title}”
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => void load(false)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-white/14 disabled:opacity-40"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <div className="flex items-center gap-1 rounded-full bg-black/40 p-1">
          {(['list', 'reel'] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              className={classNames(
                'inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[12px] font-semibold transition-colors',
                view === v ? 'bg-[var(--accent)] text-black' : 'text-[var(--text-secondary)] hover:text-white'
              )}
            >
              {v === 'list' ? 'List' : 'Reel'}
            </button>
          ))}
        </div>
        <span className="text-[11.5px] text-[var(--text-muted)]">
          {view === 'reel' ? 'Swipe through recommendations with lyric previews and best-part playback' : 'Browse all recommendations'}
        </span>
      </div>

      {result?.seed ? (
        <div className="flex items-center gap-3 rounded-2xl border border-[var(--border)] bg-black/25 px-4 py-3">
          <Artwork track={result.seed} className="h-11 w-11 shrink-0 rounded-lg" iconSize={18} />
          <div className="min-w-0 flex-1">
            <div className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-[var(--accent)]">Based on</div>
            <div className="truncate text-[13.5px] font-semibold">{result.seed.title}</div>
            <div className="truncate text-[12px] text-[var(--text-secondary)]">{result.seed.artist}</div>
          </div>
          <span className="rounded-full bg-white/6 px-2.5 py-1 text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
            {result.origin === 'seed' ? 'up-next' : result.origin === 'home' ? 'home feed' : 'search'}
          </span>
        </div>
      ) : null}

      {loading ? (
        <div className="flex items-center gap-2 text-[13px] text-[var(--text-muted)]">
          <Spinner size={16} /> Finding music for you…
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-[#ff4d4f]/40 bg-[#ff4d4f]/8 p-5">
          <div className="text-[13.5px] font-semibold text-[#ff6b6d]">Could not load recommendations</div>
          <div className="mt-1 text-[12.5px] text-[var(--text-secondary)]">{error}</div>
          <button type="button" onClick={() => void load(false)} className="mt-3 rounded-full bg-white/8 px-4 py-1.5 text-[12.5px] font-semibold hover:bg-white/14">
            Try again
          </button>
        </div>
      ) : tracks.length === 0 ? (
        <EmptyState
          icon={<Compass size={32} />}
          title="No recommendations yet"
          subtitle="Play a song or two and Discover will suggest similar tracks from YouTube Music."
        />
      ) : view === 'reel' ? (
        <DiscoveryReel
          tracks={tracks}
          onNotInterested={(track) =>
            setResult((prev) => (prev ? { ...prev, tracks: prev.tracks.filter((t) => t.videoId !== track.videoId) } : prev))
          }
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void playTracks(tracks, 0, { sourceType: 'DISCOVER', sourceId: 'discover' })}
              className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-[12.5px] font-semibold text-black"
            >
              <Play size={14} className="fill-current" /> Play all
            </button>
            <button
              type="button"
              onClick={() => {
                enqueueTracks(tracks)
                pushToast(`Added ${tracks.length} tracks to the queue`, 'success')
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-1.5 text-[12.5px] font-semibold text-white hover:bg-white/14"
            >
              <ListMusic size={14} /> Add all to queue
            </button>
            <span className="ml-auto text-[12px] text-[var(--text-muted)]">{tracks.length} tracks</span>
          </div>

          <section>
            <SectionTitle>Recommended for you</SectionTitle>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
              {tracks.map((track, index) => {
                const active = currentTrack?.videoId === track.videoId
                return (
                  <div
                    key={`${track.videoId}-${index}`}
                    className={
                      active
                        ? 'group rounded-2xl border border-[var(--accent)]/50 bg-[var(--bg-surface-2)] p-3'
                        : 'group rounded-2xl border border-[var(--border)] bg-[var(--bg-surface-1)] p-3 transition-colors hover:border-[var(--accent)]/30 hover:bg-[var(--bg-surface-2)]'
                    }
                  >
                    <button
                      type="button"
                      title={`Play ${track.title}`}
                      onClick={() => void playTracks(tracks, index, { sourceType: 'DISCOVER', sourceId: 'discover' })}
                      className="relative block aspect-square w-full"
                    >
                      <Artwork track={track} className="h-full w-full rounded-xl" iconSize={30} />
                      <span className="absolute inset-0 flex items-center justify-center rounded-xl bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                        <Play size={30} className="fill-white text-white" />
                      </span>
                      {active ? (
                        <span className="absolute bottom-2 left-2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--accent-light)]">
                          {isPlaying ? 'Playing' : 'Paused'}
                        </span>
                      ) : null}
                    </button>
                    <div className="mt-2.5 flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-semibold">{track.title}</div>
                        <div className="truncate text-[11.5px] text-[var(--text-secondary)]">{track.artist}</div>
                        <div className="mt-0.5 text-[10.5px] text-[var(--text-muted)]">{formatSeconds(track.durationSec)}</div>
                      </div>
                      <button
                        type="button"
                        aria-label={likedIds.has(track.videoId) ? 'Unlike' : 'Like'}
                        title={likedIds.has(track.videoId) ? 'Unlike' : 'Like'}
                        onClick={() => void toggleTrackLike(track)}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-white/8 hover:text-white"
                      >
                        <Heart size={15} className={likedIds.has(track.videoId) ? 'fill-[#ff5c7a] text-[#ff5c7a]' : ''} />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        </>
      )}
    </div>
  )
}
