import { useCallback, useEffect, useState } from 'react'
import {
  CircleAlert,
  Clock,
  FolderPlus,
  Heart,
  Library,
  Music2,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Upload
} from 'lucide-react'
import type { HistoryRecord, Track } from '@shared/types'
import type { YTHomeFeed, YTSection } from '@shared/youtube'
import { api } from '../api/obsidian'
import { useAppStore } from '../stores/appStore'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlayerStore } from '../stores/playerStore'
import { Artwork } from '../components/Artwork'
import { EmptyState, SectionTitle } from '../components/ui'
import { formatCount, formatRelativeTime, formatSeconds, classNames } from '../lib/format'
import { playTracks, recordSearchPick } from '../lib/actions'

function greetingForNow(): string {
  const h = new Date().getHours()
  if (h < 5) return 'Good night'
  if (h < 12) return 'Good morning'
  if (h < 17) return 'Good afternoon'
  return 'Good evening'
}

function historyToTrack(h: HistoryRecord): Track {
  return {
    videoId: h.videoId,
    title: h.title,
    artist: h.uploader,
    thumbnailUrl: h.thumbnailUrl,
    type: 'song'
  }
}

function isPlayable(t: Track): boolean {
  return !t.type || t.type === 'song' || t.type === 'video'
}

function HomeShelf({ section }: { section: YTSection }) {
  const navigate = useAppStore((s) => s.navigate)
  const likedIds = useLibraryStore((s) => s.likedIds)
  const currentTrack = usePlayerStore((s) => s.currentTrack)
  const playable = section.tracks.filter(isPlayable)

  const onClick = (track: Track): void => {
    if (track.type === 'album') {
      navigate({ name: 'album', browseId: track.videoId })
      return
    }
    if (track.type === 'artist') {
      navigate({ name: 'artist', browseId: track.videoId })
      return
    }
    if (track.type === 'playlist') {
      navigate({ name: 'remote_playlist', browseId: track.videoId })
      return
    }
    const idx = playable.findIndex((t) => t.videoId === track.videoId)
    void recordSearchPick(track)
    void playTracks(playable, Math.max(0, idx), { sourceType: 'HOME_FEED', sourceId: section.id })
  }

  return (
    <section>
      <SectionTitle
        action={
          playable.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                if (playable[0]) void recordSearchPick(playable[0])
                void playTracks(playable, 0, { sourceType: 'HOME_FEED', sourceId: section.id })
              }}
              className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--accent)] hover:underline"
            >
              <Play size={12} className="fill-current" /> Play all
            </button>
          ) : undefined
        }
      >
        {section.title}
      </SectionTitle>
      <div className="flex gap-3 overflow-x-auto pb-2">
        {section.tracks.map((track, i) => {
          const round = track.type === 'artist'
          const active = currentTrack?.videoId === track.videoId
          return (
            <button
              key={`${track.videoId}-${i}`}
              type="button"
              onClick={() => onClick(track)}
              title={`Open ${track.title}`}
              data-track-type={track.type ?? 'song'}
              data-video-id={track.videoId}
              className={classNames(
                'group w-[168px] shrink-0 rounded-2xl border p-3 text-left transition-colors',
                active ? 'border-[var(--accent)]/50 bg-[var(--bg-surface-2)]' : 'border-[var(--border)] bg-[var(--bg-surface-1)] hover:border-[var(--accent)]/30 hover:bg-[var(--bg-surface-2)]'
              )}
            >
              <div className="relative aspect-square w-full">
                <Artwork track={track} className={classNames('h-full w-full', round ? 'rounded-full' : 'rounded-xl')} iconSize={28} />
                {isPlayable(track) ? (
                  <span className="absolute inset-0 flex items-center justify-center rounded-xl bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                    <Play size={26} className="fill-white text-white" />
                  </span>
                ) : null}
              </div>
              <div className="mt-2.5 truncate text-[13px] font-semibold">{track.title}</div>
              <div className="truncate text-[11.5px] text-[var(--text-secondary)]">
                {track.artist || (track.type === 'album' ? 'Album' : track.type === 'artist' ? 'Artist' : track.type === 'playlist' ? 'Playlist' : '')}
              </div>
              {isPlayable(track) && likedIds.has(track.videoId) ? (
                <div className="mt-1 flex items-center gap-1 text-[10.5px] text-[#ff5c7a]">
                  <Heart size={10} className="fill-current" /> Liked
                </div>
              ) : null}
            </button>
          )
        })}
      </div>
    </section>
  )
}

export function HomePage() {
  const navigate = useAppStore((s) => s.navigate)
  const pushToast = useAppStore((s) => s.pushToast)
  const setPendingSearchQuery = useAppStore((s) => s.setPendingSearchQuery)
  const settings = useAppStore((s) => s.settings)
  const setSetting = useAppStore((s) => s.setSetting)
  const localTracks = useLibraryStore((s) => s.localTracks)
  const localFolders = useLibraryStore((s) => s.localFolders)
  const playlists = useLibraryStore((s) => s.playlists)
  const likedIds = useLibraryStore((s) => s.likedIds)
  const history = useLibraryStore((s) => s.history)
  const scanning = useLibraryStore((s) => s.scanning)
  const scanProgressText = useLibraryStore((s) => s.scanProgressText)
  const pickAndAddFolder = useLibraryStore((s) => s.pickAndAddFolder)
  const scan = useLibraryStore((s) => s.scan)
  const setQueue = usePlayerStore((s) => s.setQueue)
  const toggleLike = useLibraryStore((s) => s.toggleLike)

  const [feed, setFeed] = useState<YTHomeFeed | null>(null)
  const [feedLoading, setFeedLoading] = useState(true)
  const [feedError, setFeedError] = useState<string | null>(null)

  const loadFeed = useCallback(async (): Promise<void> => {
    setFeedLoading(true)
    setFeedError(null)
    try {
      const res = await api.yt.home()
      setFeed(res)
    } catch (error) {
      setFeedError(error instanceof Error ? error.message : String(error))
    } finally {
      setFeedLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadFeed()
  }, [loadFeed])

  const onImportFolder = async (): Promise<void> => {
    try {
      const picked = await pickAndAddFolder()
      if (!picked) return
      await scan()
      pushToast('Folder added and scanned', 'success')
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  const playHistory = async (index: number): Promise<void> => {
    try {
      await setQueue(history.map(historyToTrack), index, { sourceType: 'HOME_FEED', sourceId: 'recent' })
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  const stats = [
    { label: 'Local tracks', value: formatCount(localTracks.length), icon: Music2, page: { name: 'library' as const } },
    { label: 'Playlists', value: formatCount(playlists.playlists.length), icon: Library, page: { name: 'library' as const } },
    { label: 'Liked songs', value: formatCount(likedIds.size), icon: Heart, page: { name: 'liked' as const } },
    { label: 'Plays', value: formatCount(history.reduce((a, h) => a + h.playCount, 0)), icon: Clock, page: { name: 'history' as const } }
  ]

  return (
    <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-8 px-8 py-8">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-[28px] border border-[var(--border)] bg-gradient-to-br from-[#1c1a18] via-[#0f0f10] to-black p-8">
        <div className="pointer-events-none absolute -right-24 -top-24 h-[320px] w-[320px] rounded-full bg-[var(--accent)]/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 left-1/3 h-[260px] w-[260px] rounded-full bg-[#5b6cff]/10 blur-3xl" />
        <div className="relative flex flex-col gap-5">
          <div className="flex items-center gap-3 text-[12px] font-semibold uppercase tracking-[0.22em] text-[var(--accent)]">
            <Sparkles size={14} /> Obsidian Music for Windows
          </div>
          <h1 className="text-[34px] font-bold leading-tight" style={{ fontFamily: 'var(--font-display)' }}>
            {greetingForNow()}.
            <span className="block text-[var(--text-secondary)]">What would you like to listen to?</span>
          </h1>
          <p className="max-w-2xl text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
            Local lossless playback, YouTube Music catalogue, Native Lossless (Monochrome) streams, JioSaavn and your own
            Addon servers — with synced lyrics, playlists, downloads and a 15-band equalizer.
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => navigate({ name: 'search' })}
              className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-[13px] font-semibold text-black transition-transform hover:scale-[1.02] active:scale-95"
            >
              <Search size={16} /> Search YouTube Music
            </button>
            <button
              type="button"
              onClick={() => void onImportFolder()}
              className="inline-flex items-center gap-2 rounded-full bg-white/8 px-5 py-2.5 text-[13px] font-semibold text-white transition-colors hover:bg-white/14"
            >
              <FolderPlus size={16} /> Import local folder
            </button>
            <button
              type="button"
              onClick={() => navigate({ name: 'library' })}
              className="inline-flex items-center gap-2 rounded-full bg-white/8 px-5 py-2.5 text-[13px] font-semibold text-white transition-colors hover:bg-white/14"
            >
              <Library size={16} /> Open library
            </button>
          </div>
        </div>
      </section>

      {/* First-run welcome */}
      {settings && !settings.onboarding_complete ? (
        <section className="relative overflow-hidden rounded-3xl border border-[var(--accent)]/30 bg-[var(--accent)]/8 p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[var(--accent)]">Welcome</div>
              <h2 className="mt-1 text-[22px] font-bold" style={{ fontFamily: 'var(--font-display)' }}>
                Welcome to Obsidian Music for Windows
              </h2>
              <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-[var(--text-secondary)]">
                Import a folder of music to get started, or search YouTube Music. You can also drag &amp; drop audio files or folders onto this window at any time.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => void onImportFolder()}
                className="inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-4 py-2 text-[12.5px] font-semibold text-black hover:opacity-90"
              >
                <Upload size={14} /> Import a music folder
              </button>
              <button
                type="button"
                onClick={() => void setSetting('onboarding_complete', true).catch((e) => pushToast(String(e), 'error'))}
                className="rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-white/14"
              >
                Dismiss
              </button>
            </div>
          </div>
        </section>
      ) : null}

      {/* Stats */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s) => {
          const Icon = s.icon
          return (
            <button
              key={s.label}
              type="button"
              onClick={() => navigate(s.page)}
              className="card flex items-center gap-3.5 p-4 text-left transition-colors hover:border-[var(--accent)]/30 hover:bg-[var(--bg-surface-2)]"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--accent)]/12 text-[var(--accent)]">
                <Icon size={20} />
              </span>
              <span>
                <span className="block text-[22px] font-bold leading-none" style={{ fontFamily: 'var(--font-display)' }}>
                  {s.value}
                </span>
                <span className="mt-1 block text-[12px] text-[var(--text-secondary)]">{s.label}</span>
              </span>
            </button>
          )
        })}
      </section>

      {/* YouTube Music home */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <SectionTitle>YouTube Music</SectionTitle>
          <div className="flex items-center gap-2">
            {feed?.fromCache ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/6 px-3 py-1 text-[11px] text-[var(--text-secondary)]">
                <CircleAlert size={12} /> Showing cached home
              </span>
            ) : null}
            <button
              type="button"
              onClick={() => void loadFeed()}
              disabled={feedLoading}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/6 px-3 py-1 text-[11.5px] text-[var(--text-secondary)] hover:bg-white/10 hover:text-white disabled:opacity-50"
            >
              <RefreshCw size={12} className={feedLoading ? 'animate-spin' : ''} /> Refresh
            </button>
          </div>
        </div>

        {feed?.chips && feed.chips.length > 0 ? (
          <div className="mb-4 flex flex-wrap gap-2">
            {feed.chips.slice(0, 12).map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => {
                  setPendingSearchQuery(chip)
                  navigate({ name: 'search' })
                }}
                className="rounded-full bg-white/6 px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-white/12 hover:text-white"
              >
                {chip}
              </button>
            ))}
          </div>
        ) : null}

        {feedLoading && !feed ? (
          <div className="flex gap-3 overflow-hidden">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="w-[168px] shrink-0 rounded-2xl border border-[var(--border)] bg-[var(--bg-surface-1)] p-3">
                <div className="aspect-square w-full animate-pulse rounded-xl bg-white/6" />
                <div className="mt-2.5 h-3 w-3/4 animate-pulse rounded bg-white/6" />
                <div className="mt-1.5 h-2.5 w-1/2 animate-pulse rounded bg-white/4" />
              </div>
            ))}
          </div>
        ) : feedError && !feed ? (
          <div className="rounded-2xl border border-[#ff4d4f]/40 bg-[#ff4d4f]/8 p-5">
            <div className="text-[13.5px] font-semibold text-[#ff6b6d]">Could not load YouTube Music home</div>
            <div className="mt-1 text-[12.5px] text-[var(--text-secondary)]">{feedError}</div>
            <button type="button" onClick={() => void loadFeed()} className="mt-3 rounded-full bg-white/8 px-4 py-1.5 text-[12.5px] font-semibold hover:bg-white/14">
              Try again
            </button>
          </div>
        ) : feed && feed.sections.length > 0 ? (
          <div className="flex flex-col gap-6">
            {feed.sections.map((section) => (
              <HomeShelf key={section.id} section={section} />
            ))}
          </div>
        ) : (
          <div className="card p-6 text-center text-[13px] text-[var(--text-muted)]">No home shelves available right now.</div>
        )}
      </section>

      {/* Downloaded playlists */}
      {playlists.downloadFolders.length > 0 ? (
        <section>
          <SectionTitle>Downloaded Playlists</SectionTitle>
          <div className="flex gap-3 overflow-x-auto pb-2">
            {playlists.downloadFolders.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => navigate({ name: 'playlist', playlistId: p.id })}
                className="w-[168px] shrink-0 rounded-2xl border border-[var(--border)] bg-[var(--bg-surface-1)] p-3 text-left transition-colors hover:border-[var(--accent)]/30 hover:bg-[var(--bg-surface-2)]"
              >
                <Artwork track={{ thumbnailUrl: p.coverArtUrl }} className="aspect-square w-full rounded-xl" iconSize={28} />
                <div className="mt-2.5 truncate text-[13px] font-semibold">{p.name}</div>
                <div className="truncate text-[11.5px] text-[var(--text-secondary)]">{p.trackCount} downloaded</div>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {/* Recently played */}
      <section>
        <SectionTitle
          action={
            history.length > 0 ? (
              <button type="button" onClick={() => navigate({ name: 'history' })} className="text-[12.5px] font-medium text-[var(--accent)] hover:underline">
                View all
              </button>
            ) : undefined
          }
        >
          Recently played
        </SectionTitle>
        {history.length === 0 ? (
          <div className="card p-6 text-center text-[13px] text-[var(--text-muted)]">
            Nothing played yet. Import a folder or search for a song to get started.
          </div>
        ) : (
          <div className="flex gap-3 overflow-x-auto pb-2">
            {history.slice(0, 16).map((item, i) => (
              <button
                key={item.videoId}
                type="button"
                onClick={() => void playHistory(i)}
                title={`Play ${item.title}`}
                className="group w-[168px] shrink-0 rounded-2xl border border-[var(--border)] bg-[var(--bg-surface-1)] p-3 text-left transition-colors hover:border-[var(--accent)]/30 hover:bg-[var(--bg-surface-2)]"
              >
                <div className="relative aspect-square w-full">
                  <Artwork track={{ thumbnailUrl: item.thumbnailUrl }} className="h-full w-full rounded-xl" iconSize={28} />
                  <span className="absolute inset-0 flex items-center justify-center rounded-xl bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                    <Play size={26} className="fill-white text-white" />
                  </span>
                </div>
                <div className="mt-2.5 truncate text-[13px] font-semibold">{item.title}</div>
                <div className="truncate text-[11.5px] text-[var(--text-secondary)]">{item.uploader}</div>
                <div className="mt-1 text-[10.5px] text-[var(--text-muted)]">{formatRelativeTime(item.timestampMs)}</div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Local folders */}
      <section>
        <SectionTitle
          action={
            <button
              type="button"
              onClick={() => void onImportFolder()}
              disabled={scanning}
              className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--accent)] hover:underline disabled:opacity-50"
            >
              <FolderPlus size={14} /> Add folder
            </button>
          }
        >
          Local library
        </SectionTitle>
        {localFolders.length === 0 ? (
          <EmptyState
            icon={<Upload size={30} />}
            title="No local folders yet"
            subtitle="Add a folder of music and Obsidian will index tags, cover art and durations automatically. You can also drag & drop files onto the window."
            action={
              <button type="button" onClick={() => void onImportFolder()} className="rounded-full bg-[var(--accent)] px-4 py-2 text-[12.5px] font-semibold text-black">
                Choose a folder
              </button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {localFolders.map((f) => (
              <div key={f.path} className="card flex items-center gap-3 p-4">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/6 text-[var(--accent)]">
                  <Music2 size={18} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13.5px] font-semibold">{f.path.split(/[\\/]/).filter(Boolean).pop() ?? f.path}</div>
                  <div className="truncate text-[11.5px] text-[var(--text-muted)]">{f.path}</div>
                </div>
                <span className="shrink-0 rounded-full bg-white/6 px-2.5 py-1 text-[11px] text-[var(--text-secondary)]">
                  {f.trackCount ?? 0} tracks
                </span>
              </div>
            ))}
          </div>
        )}
        {scanProgressText ? <div className="mt-2 text-[11.5px] text-[var(--text-muted)]">{scanProgressText}</div> : null}
      </section>

      {/* Local tracks preview */}
      {localTracks.length > 0 ? (
        <section>
          <SectionTitle>Recently added local tracks</SectionTitle>
          <ul className="flex flex-col gap-0.5">
            {localTracks.slice(0, 8).map((t) => (
              <li key={t.id} className="flex items-center gap-3 rounded-xl px-2.5 py-1.5 hover:bg-white/5">
                <Artwork track={{ artworkPath: t.artworkPath }} className="h-11 w-11 shrink-0 rounded-lg" iconSize={18} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13.5px] font-medium">{t.title}</div>
                  <div className="truncate text-[12px] text-[var(--text-secondary)]">
                    {t.artist}
                    {t.album ? ` · ${t.album}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  title={`Like ${t.title}`}
                  onClick={() => void toggleLike({ videoId: t.id, title: t.title, artist: t.artist, type: 'song' }).catch((e) => pushToast(String(e), 'error'))}
                  className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-white/8 hover:text-white"
                >
                  <Heart size={15} className={likedIds.has(t.id) ? 'fill-[#ff5c7a] text-[#ff5c7a]' : ''} />
                </button>
                <span className="text-[11.5px] tabular-nums text-[var(--text-muted)]">{formatSeconds(t.durationSec)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}
