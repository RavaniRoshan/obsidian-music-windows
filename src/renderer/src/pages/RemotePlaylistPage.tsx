import { useEffect, useState } from 'react'
import { ArrowLeft, ListMusic, ListPlus, Play, Shuffle } from 'lucide-react'
import type { YTPlaylistResult } from '@shared/youtube'
import { api } from '../api/obsidian'
import { useAppStore } from '../stores/appStore'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlayerStore } from '../stores/playerStore'
import { Artwork } from '../components/Artwork'
import { EmptyState, SectionTitle, Spinner } from '../components/ui'
import { TrackRow } from '../components/TrackRow'
import { enqueueTracks, playTracks, recordSearchPick, toggleTrackLike } from '../lib/actions'
import { useAddToPlaylistDialog } from '../hooks/useAddToPlaylistDialog'
import { formatSeconds } from '../lib/format'

export function RemotePlaylistPage({ browseId }: { browseId: string }) {
  const navigate = useAppStore((s) => s.navigate)
  const pushToast = useAppStore((s) => s.pushToast)
  const likedIds = useLibraryStore((s) => s.likedIds)
  const refreshPlaylists = useLibraryStore((s) => s.refreshPlaylists)
  const currentTrack = usePlayerStore((s) => s.currentTrack)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const addToQueue = usePlayerStore((s) => s.addToQueue)
  const playNext = usePlayerStore((s) => s.playNext)
  const { openFor: openAddToPlaylist, dialog: addToPlaylistDialog } = useAddToPlaylistDialog()

  const [data, setData] = useState<YTPlaylistResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    api.yt
      .playlist(browseId)
      .then((res) => {
        if (!cancelled) setData(res)
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [browseId])

  const saveAsPlaylist = async (): Promise<void> => {
    if (!data || data.tracks.length === 0 || saving) return
    setSaving(true)
    try {
      const id = await api.playlists.create(data.title || 'Playlist')
      for (const t of data.tracks) {
        await api.playlists.addTrack(id, t)
      }
      await refreshPlaylists()
      pushToast(`Saved "${data.title}" to your library`, 'success')
      navigate({ name: 'playlist', playlistId: id })
    } catch (e) {
      pushToast(e instanceof Error ? e.message : String(e), 'error')
    } finally {
      setSaving(false)
    }
  }

  const totalSec = data?.tracks.reduce((a, t) => a + (t.durationSec ?? 0), 0) ?? 0

  return (
    <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-7 px-8 py-8">
      <button type="button" onClick={() => navigate({ name: 'search' })} className="inline-flex w-fit items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-white">
        <ArrowLeft size={15} /> Search
      </button>

      {loading ? (
        <div className="flex items-center gap-2 text-[13px] text-[var(--text-muted)]">
          <Spinner size={16} /> Loading playlist…
        </div>
      ) : error ? (
        <EmptyState icon={<ListMusic size={32} />} title="Could not load playlist" subtitle={error} />
      ) : data ? (
        <>
          <header className="flex items-end gap-6">
            <Artwork track={{ thumbnailUrl: data.thumbnailUrl }} className="h-[190px] w-[190px] rounded-[26px] shadow-2xl" iconSize={54} />
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[var(--accent)]">Playlist</div>
              <h1 className="mt-1 truncate text-[34px] font-bold leading-tight" style={{ fontFamily: 'var(--font-display)' }}>
                {data.title}
              </h1>
              <p className="mt-1 text-[14px] text-[var(--text-secondary)]">{data.author}</p>
              <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                {data.tracks.length} songs{totalSec > 0 ? ` · ${formatSeconds(totalSec)}` : ''}
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={data.tracks.length === 0}
                  onClick={() => {
                    if (data.tracks[0]) recordSearchPick(data.tracks[0])
                    void playTracks(data.tracks, 0, { sourceType: 'REMOTE_PLAYLIST', sourceId: browseId })
                  }}
                  className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-[13px] font-semibold text-black disabled:opacity-40"
                >
                  <Play size={15} className="fill-current" /> Play
                </button>
                <button
                  type="button"
                  disabled={data.tracks.length === 0}
                  onClick={() => {
                    const shuffled = [...data.tracks].sort(() => Math.random() - 0.5)
                    void playTracks(shuffled, 0, { sourceType: 'REMOTE_PLAYLIST', sourceId: browseId })
                  }}
                  className="inline-flex items-center gap-2 rounded-full bg-white/8 px-5 py-2.5 text-[13px] font-semibold hover:bg-white/14 disabled:opacity-40"
                >
                  <Shuffle size={15} /> Shuffle
                </button>
                <button
                  type="button"
                  disabled={data.tracks.length === 0}
                  onClick={() => enqueueTracks(data.tracks)}
                  className="inline-flex items-center gap-2 rounded-full bg-white/8 px-5 py-2.5 text-[13px] font-semibold hover:bg-white/14 disabled:opacity-40"
                >
                  <ListMusic size={15} /> Add to queue
                </button>
                <button
                  type="button"
                  disabled={data.tracks.length === 0 || saving}
                  onClick={() => void saveAsPlaylist()}
                  className="inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-5 py-2.5 text-[13px] font-semibold text-black hover:opacity-90 disabled:opacity-40"
                >
                  <ListPlus size={15} /> {saving ? 'Saving…' : 'Save to library'}
                </button>
              </div>
            </div>
          </header>

          <section>
            <SectionTitle>Tracks</SectionTitle>
            {data.tracks.length === 0 ? (
              <EmptyState icon={<ListMusic size={30} />} title="This playlist has no playable tracks" />
            ) : (
              <ul className="flex flex-col gap-0.5">
                {data.tracks.map((t, i) => (
                  <TrackRow
                    key={`${t.videoId}-${i}`}
                    track={t}
                    index={i}
                    active={currentTrack?.videoId === t.videoId}
                    playing={isPlaying}
                    liked={likedIds.has(t.videoId)}
                    onPlay={() => {
                      recordSearchPick(t)
                      void playTracks(data.tracks, i, { sourceType: 'REMOTE_PLAYLIST', sourceId: browseId })
                    }}
                    onToggleLike={() => void toggleTrackLike(t)}
                    onAddToQueue={() => addToQueue(t)}
                    onPlayNext={() => playNext(t)}
                    onAddToPlaylist={() => openAddToPlaylist(t)}
                  />
                ))}
              </ul>
            )}
          </section>
        </>
      ) : null}
      {addToPlaylistDialog}
    </div>
  )
}
