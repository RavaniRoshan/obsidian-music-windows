import { useCallback, useEffect, useRef, useState } from 'react'
import { Heart, ListMusic, Music2, Play, Plus, Search, Shuffle, X } from 'lucide-react'
import type { Track } from '@shared/types'
import type { MusicSearchType, YTSearchResults, YTSuggestions } from '@shared/youtube'
import type { SearchHistoryRecord } from '@shared/types'
import { api } from '../api/obsidian'
import { useAppStore } from '../stores/appStore'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlayerStore } from '../stores/playerStore'
import { Artwork } from '../components/Artwork'
import { BrowseCard } from '../components/BrowseCard'
import { TrackRow } from '../components/TrackRow'
import { EmptyState, SectionTitle, Spinner } from '../components/ui'
import { enqueueTracks, playTracks, playableTracks, recordSearchPick, toggleTrackLike } from '../lib/actions'
import { useAddToPlaylistDialog } from '../hooks/useAddToPlaylistDialog'
import { classNames } from '../lib/format'

const FILTERS: { key: MusicSearchType; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'song', label: 'Songs' },
  { key: 'video', label: 'Videos' },
  { key: 'album', label: 'Albums' },
  { key: 'artist', label: 'Artists' },
  { key: 'playlist', label: 'Playlists' }
]

const RECENT_QUERIES_KEY = 'obsidian.recentQueries.v1'

function loadRecentQueries(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_QUERIES_KEY)
    if (!raw) return []
    const arr = JSON.parse(raw)
    return Array.isArray(arr) ? (arr as string[]).slice(0, 12) : []
  } catch {
    return []
  }
}

function saveRecentQuery(q: string): void {
  try {
    const current = loadRecentQueries().filter((x) => x.toLowerCase() !== q.toLowerCase())
    localStorage.setItem(RECENT_QUERIES_KEY, JSON.stringify([q, ...current].slice(0, 12)))
  } catch {
    // ignore
  }
}

export function SearchPage() {
  const navigate = useAppStore((s) => s.navigate)
  const likedIds = useLibraryStore((s) => s.likedIds)
  const currentTrack = usePlayerStore((s) => s.currentTrack)
  const pendingSearchQuery = useAppStore((s) => s.pendingSearchQuery)
  const setPendingSearchQuery = useAppStore((s) => s.setPendingSearchQuery)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const addToQueue = usePlayerStore((s) => s.addToQueue)
  const playNext = usePlayerStore((s) => s.playNext)
  const { openFor: openAddToPlaylist, dialog: addToPlaylistDialog } = useAddToPlaylistDialog()

  const [query, setQuery] = useState('')
  const [submitted, setSubmitted] = useState('')
  const [filter, setFilter] = useState<MusicSearchType>('all')
  const [results, setResults] = useState<YTSearchResults | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [suggestions, setSuggestions] = useState<YTSuggestions | null>(null)
  const [showSuggestions, setShowSuggestions] = useState(false)
  const [historyTracks, setHistoryTracks] = useState<SearchHistoryRecord[]>([])
  const [recentQueries, setRecentQueries] = useState<string[]>(() => loadRecentQueries())
  const inputRef = useRef<HTMLInputElement>(null)
  const requestSeq = useRef(0)
  const initializedFromPending = useRef(false)

  const refreshSearchHistory = useCallback(async (): Promise<void> => {
    try {
      setHistoryTracks(await api.searchHistory.list())
    } catch {
      setHistoryTracks([])
    }
  }, [])

  useEffect(() => {
    void refreshSearchHistory()
    inputRef.current?.focus()
  }, [refreshSearchHistory])

  // Debounced suggestions
  useEffect(() => {
    const q = query.trim()
    if (!q) {
      setSuggestions(null)
      return
    }
    let cancelled = false
    const timer = setTimeout(() => {
      api.yt
        .suggestions(q)
        .then((r) => {
          if (!cancelled) setSuggestions(r)
        })
        .catch(() => {
          if (!cancelled) setSuggestions(null)
        })
    }, 260)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [query])

  const runSearch = useCallback(
    async (rawQuery: string, searchFilter: MusicSearchType): Promise<void> => {
      const q = rawQuery.trim()
      if (!q) return
      const seq = ++requestSeq.current
      setSubmitted(q)
      setLoading(true)
      setError(null)
      setShowSuggestions(false)
      saveRecentQuery(q)
      setRecentQueries(loadRecentQueries())
      try {
        const res = await api.yt.search(q, searchFilter)
        if (seq !== requestSeq.current) return
        setResults(res)
      } catch (e) {
        if (seq !== requestSeq.current) return
        setResults(null)
        const message = e instanceof Error ? e.message : String(e)
        setError(message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
      } finally {
        if (seq === requestSeq.current) setLoading(false)
      }
    },
    []
  )
  useEffect(() => {
    if (!pendingSearchQuery || initializedFromPending.current) return
    initializedFromPending.current = true
    const q = pendingSearchQuery
    setPendingSearchQuery(null)
    setQuery(q)
    void runSearch(q, filter)
  }, [pendingSearchQuery, setPendingSearchQuery, runSearch, filter])

  const openArtist = (browseId: string): void => navigate({ name: 'artist', browseId })
  const openAlbum = (browseId: string): void => navigate({ name: 'album', browseId })
  const openPlaylist = (browseId: string): void => navigate({ name: 'remote_playlist', browseId })

  const playable: Track[] = results ? playableTracks(filter === 'all' ? [...results.songs, ...results.videos] : filter === 'song' ? results.songs : filter === 'video' ? results.videos : []) : []

  const onPlayFromList = (track: Track): void => {
    const idx = playable.findIndex((t) => t.videoId === track.videoId)
    void recordSearchPick(track).then(refreshSearchHistory)
    void playTracks(playable, idx >= 0 ? idx : 0, { sourceType: 'SEARCH', sourceId: submitted || query })
    if (localStorage.getItem(RECENT_QUERIES_KEY)) setRecentQueries(loadRecentQueries())
  }

  const onPlayHistoryTrack = (rec: SearchHistoryRecord): void => {
    const track: Track = { videoId: rec.videoId, title: rec.title, artist: rec.uploader, thumbnailUrl: rec.thumbnailUrl, type: 'song' }
    void playTracks([track], 0)
  }

  const renderList = (tracks: Track[], typeLabel: string): React.ReactNode => {
    if (tracks.length === 0) return null
    return (
      <section key={typeLabel}>
        <SectionTitle
          action={
            <div className="flex items-center gap-1.5">
              {playableTracks(tracks).length > 0 ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const list = playableTracks(tracks)
                      if (list[0]) recordSearchPick(list[0])
                      void playTracks(list, 0, { sourceType: 'SEARCH', sourceId: submitted || query })
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-3 py-1 text-[11.5px] font-semibold text-white hover:bg-white/14"
                  >
                    <Play size={12} className="fill-current" /> Play all
                  </button>
                  <button
                    type="button"
                    onClick={() => enqueueTracks(playableTracks(tracks))}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-3 py-1 text-[11.5px] font-semibold text-white hover:bg-white/14"
                  >
                    <ListMusic size={12} /> Queue
                  </button>
                </>
              ) : null}
            </div>
          }
        >
          {typeLabel} <span className="ml-1 text-[12px] font-normal text-[var(--text-muted)]">({tracks.length})</span>
        </SectionTitle>
        <ul className="flex flex-col gap-0.5">
          {tracks.map((t, i) => (
            <TrackRow
              key={`${t.videoId}-${i}`}
              track={t}
              index={i}
              active={currentTrack?.videoId === t.videoId}
              playing={isPlaying}
              liked={likedIds.has(t.videoId)}
              onPlay={() => onPlayFromList(t)}
              onToggleLike={() => void toggleTrackLike(t)}
              onAddToQueue={() => addToQueue(t)}
                    onPlayNext={() => playNext(t)}
              onAddToPlaylist={() => openAddToPlaylist(t)}
            />
          ))}
        </ul>
      </section>
    )
  }

  const renderBrowse = (tracks: Track[], title: string, onOpen: (t: Track) => void): React.ReactNode => {
    if (tracks.length === 0) return null
    return (
      <section key={title}>
        <SectionTitle>{title}</SectionTitle>
        <div className="flex flex-wrap gap-1">
          {tracks.map((t, i) => (
            <BrowseCard key={`${t.videoId}-${i}`} track={t} onClick={() => onOpen(t)} />
          ))}
        </div>
      </section>
    )
  }

  const showIdle = !submitted && !loading && !results
  const topResult = results?.topResult && (filter === 'all' || filter === 'song') ? results.topResult : null

  return (
    <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-6 px-8 py-8">
      <div className="relative">
        <div className="flex items-center gap-2 rounded-2xl border border-[var(--border-alt)] bg-black/35 px-4 py-3 focus-within:border-[var(--accent)]/60">
          <Search size={18} className="shrink-0 text-[var(--text-muted)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setShowSuggestions(true)
            }}
            onFocus={() => setShowSuggestions(true)}
            onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void runSearch(query, filter)
              if (e.key === 'Escape') {
                setShowSuggestions(false)
                inputRef.current?.blur()
              }
            }}
            placeholder="Search songs, artists, albums, playlists…"
            className="flex-1 bg-transparent text-[15px] outline-none placeholder:text-[var(--text-muted)]"
            autoFocus
          />
          {query ? (
            <button
              type="button"
              title="Clear"
              onClick={() => {
                setQuery('')
                setResults(null)
                setSubmitted('')
                setSuggestions(null)
                inputRef.current?.focus()
              }}
              className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-white/8 hover:text-white"
            >
              <X size={15} />
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => void runSearch(query, filter)}
            disabled={!query.trim()}
            className="rounded-full bg-[var(--accent)] px-4 py-1.5 text-[12.5px] font-semibold text-black disabled:opacity-40"
          >
            Search
          </button>
        </div>

        {showSuggestions && (suggestions?.queries?.length || suggestions?.songs?.length) ? (
          <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-20 max-h-[380px] overflow-y-auto rounded-2xl border border-[var(--border-alt)] bg-[var(--bg-surface-2)] p-2 shadow-2xl">
            {(suggestions?.queries ?? []).map((s) => (
              <button
                key={`q-${s}`}
                type="button"
                onClick={() => {
                  setQuery(s)
                  void runSearch(s, filter)
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13.5px] hover:bg-white/6"
              >
                <Search size={14} className="text-[var(--text-muted)]" />
                <span className="truncate">{s}</span>
              </button>
            ))}
            {(suggestions?.songs ?? []).map((s) => (
              <button
                key={`s-${s.videoId}`}
                type="button"
                onClick={() => {
                  setQuery(s.title)
                  void runSearch(s.title, filter)
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-1.5 text-left hover:bg-white/6"
              >
                <Artwork track={s} className="h-8 w-8 rounded-md" iconSize={13} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{s.title}</span>
                  <span className="block truncate text-[11px] text-[var(--text-muted)]">{s.artist}</span>
                </span>
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {/* Filter chips */}
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => {
              setFilter(f.key)
              if (submitted) void runSearch(submitted, f.key)
            }}
            className={classNames(
              'rounded-full px-4 py-1.5 text-[12.5px] font-semibold transition-colors',
              filter === f.key ? 'bg-[var(--accent)] text-black' : 'bg-white/6 text-[var(--text-secondary)] hover:bg-white/10 hover:text-white'
            )}
          >
            {f.label}
          </button>
        ))}
        {loading ? (
          <span className="ml-2 inline-flex items-center gap-2 text-[12px] text-[var(--text-muted)]">
            <Spinner size={13} /> Searching…
          </span>
        ) : null}
      </div>

      {/* Idle: recent searches / history tracks */}
      {showIdle ? (
        <div className="flex flex-col gap-6">
          {recentQueries.length > 0 ? (
            <section>
              <SectionTitle>Recent searches</SectionTitle>
              <div className="flex flex-wrap gap-2">
                {recentQueries.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => {
                      setQuery(q)
                      void runSearch(q, filter)
                    }}
                    className="rounded-full bg-white/6 px-3.5 py-1.5 text-[12.5px] text-[var(--text-secondary)] hover:bg-white/12 hover:text-white"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          {historyTracks.length > 0 ? (
            <section>
              <SectionTitle
                action={
                  <button
                    type="button"
                    onClick={() => {
                      void api.searchHistory.clear().then(refreshSearchHistory)
                    }}
                    className="text-[12px] text-[var(--text-muted)] hover:text-white"
                  >
                    Clear
                  </button>
                }
              >
                Recently opened from search
              </SectionTitle>
              <ul className="flex flex-col gap-0.5">
                {historyTracks.map((rec) => (
                  <li key={rec.videoId} className="group flex items-center gap-3 rounded-xl px-2.5 py-1.5 hover:bg-white/5">
                    <button type="button" onClick={() => onPlayHistoryTrack(rec)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                      <Artwork track={{ thumbnailUrl: rec.thumbnailUrl }} className="h-11 w-11 shrink-0 rounded-lg" iconSize={18} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px] font-medium">{rec.title}</span>
                        <span className="block truncate text-[12px] text-[var(--text-secondary)]">{rec.uploader}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {recentQueries.length === 0 && historyTracks.length === 0 ? (
            <EmptyState
              icon={<Search size={34} />}
              title="Search the YouTube Music catalogue"
              subtitle="Type a song, artist, album or playlist name. Press Enter to search. You can then play it from YouTube, or from your lossless sources when configured."
            />
          ) : null}
        </div>
      ) : null}

      {/* Error */}
      {error ? (
        <div className="rounded-2xl border border-[#ff4d4f]/40 bg-[#ff4d4f]/8 p-5">
          <div className="text-[14px] font-semibold text-[#ff6b6d]">Search failed</div>
          <div className="mt-1 break-words text-[12.5px] text-[var(--text-secondary)]">{error}</div>
          <button
            type="button"
            onClick={() => void runSearch(submitted || query, filter)}
            className="mt-3 rounded-full bg-white/8 px-4 py-1.5 text-[12.5px] font-semibold hover:bg-white/14"
          >
            Try again
          </button>
        </div>
      ) : null}

      {/* Loading skeleton */}
      {loading && !results ? (
        <div className="flex flex-col gap-3">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3">
              <div className="h-11 w-11 animate-pulse rounded-lg bg-white/6" />
              <div className="flex flex-1 flex-col gap-1.5">
                <div className="h-3 w-1/3 animate-pulse rounded bg-white/6" />
                <div className="h-2.5 w-1/5 animate-pulse rounded bg-white/4" />
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {/* Results */}
      {results && !loading ? (
        <div className="flex flex-col gap-7">
          {topResult ? (
            <section className="relative overflow-hidden rounded-3xl border border-[var(--border)] bg-gradient-to-br from-[var(--bg-surface-2)] to-black p-5">
              <div className="mb-3 text-[10.5px] font-semibold uppercase tracking-[0.22em] text-[var(--accent)]">Top match</div>
              <div className="flex items-center gap-5">
                <button type="button" onClick={() => onPlayFromList(topResult)} className="group relative shrink-0" title={`Play ${topResult.title}`}>
                  <Artwork track={topResult} className="h-[108px] w-[108px] rounded-2xl shadow-2xl" iconSize={34} />
                  <span className="absolute inset-0 flex items-center justify-center rounded-2xl bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                    <Play size={30} className="fill-white text-white" />
                  </span>
                </button>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[22px] font-bold leading-tight" style={{ fontFamily: 'var(--font-display)' }}>
                    {topResult.title}
                  </div>
                  <div className="mt-1 truncate text-[14px] text-[var(--text-secondary)]">{topResult.artist}</div>
                  {topResult.album ? <div className="mt-0.5 truncate text-[12px] text-[var(--text-muted)]">{topResult.album}</div> : null}
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onPlayFromList(topResult)}
                      className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2 text-[13px] font-semibold text-black"
                    >
                      <Play size={15} className="fill-current" /> Play
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void toggleTrackLike(topResult)
                      }}
                      className="inline-flex items-center gap-2 rounded-full bg-white/8 px-4 py-2 text-[13px] font-semibold hover:bg-white/14"
                    >
                      <Heart size={14} className={likedIds.has(topResult.videoId) ? 'fill-[#ff5c7a] text-[#ff5c7a]' : ''} />
                      {likedIds.has(topResult.videoId) ? 'Liked' : 'Like'}
                    </button>
                    <button
                      type="button"
                      onClick={() => addToQueue(topResult)}
                      className="inline-flex items-center gap-2 rounded-full bg-white/8 px-4 py-2 text-[13px] font-semibold hover:bg-white/14"
                    >
                      <ListMusic size={14} /> Add to queue
                    </button>
                    <button
                      type="button"
                      onClick={() => openAddToPlaylist(topResult)}
                      className="inline-flex items-center gap-2 rounded-full bg-white/8 px-4 py-2 text-[13px] font-semibold hover:bg-white/14"
                    >
                      <Plus size={14} /> Playlist
                    </button>
                  </div>
                </div>
              </div>
            </section>
          ) : null}

          {filter === 'all' ? (
            <>
              {renderList(results.songs, 'Songs')}
              {renderList(results.videos, 'Videos')}
              {renderBrowse(results.albums, 'Albums', (t) => openAlbum(t.videoId))}
              {renderBrowse(results.artists, 'Artists', (t) => openArtist(t.videoId))}
              {renderBrowse(results.playlists, 'Playlists', (t) => openPlaylist(t.videoId))}
            </>
          ) : null}
          {filter === 'song' ? renderList(results.songs, 'Songs') : null}
          {filter === 'video' ? renderList(results.videos, 'Videos') : null}
          {filter === 'album' ? renderBrowse(results.albums, 'Albums', (t) => openAlbum(t.videoId)) : null}
          {filter === 'artist' ? renderBrowse(results.artists, 'Artists', (t) => openArtist(t.videoId)) : null}
          {filter === 'playlist' ? renderBrowse(results.playlists, 'Playlists', (t) => openPlaylist(t.videoId)) : null}

          {results.all.length === 0 && !topResult ? (
            <EmptyState icon={<Music2 size={32} />} title={`No results for “${results.query}”`} subtitle="Try a different spelling or a shorter query." />
          ) : null}

          {playable.length > 0 && filter !== 'all' ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void playTracks(playable, 0)}
                className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-[12.5px] font-semibold text-black"
              >
                <Play size={14} className="fill-current" /> Play all
              </button>
              <button
                type="button"
                onClick={() => {
                  const shuffled = [...playable].sort(() => Math.random() - 0.5)
                  void playTracks(shuffled, 0)
                }}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-1.5 text-[12.5px] font-semibold hover:bg-white/14"
              >
                <Shuffle size={14} /> Shuffle
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {addToPlaylistDialog}
    </div>
  )
}
