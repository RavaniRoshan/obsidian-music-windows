import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Download, Heart, ImagePlus, ListMusic, Pencil, Play, PlayCircle, Shuffle, Trash2 } from 'lucide-react'
import type { Playlist, PlaylistTrack, Track } from '@shared/types'
import { api } from '../api/obsidian'
import { useAppStore } from '../stores/appStore'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlayerStore } from '../stores/playerStore'
import { TrackRow } from '../components/TrackRow'
import { AddToPlaylistDialog } from '../components/AddToPlaylistDialog'
import { Artwork } from '../components/Artwork'
import { EmptyState, Modal, SectionTitle } from '../components/ui'
import { formatSeconds } from '../lib/format'
import { PLAYLIST_SORT_OPTIONS, normalizePlaylistSort, sortPlaylistTracks } from '@shared/playlists'
import { playlistTrackToTrack } from '../lib/track'

export function PlaylistPage({ playlistId, liked = false }: { playlistId: number; liked?: boolean }) {
  const navigate = useAppStore((s) => s.navigate)
  const pushToast = useAppStore((s) => s.pushToast)
  const settings = useAppStore((s) => s.settings)
  const setSetting = useAppStore((s) => s.setSetting)
  const localTracks = useLibraryStore((s) => s.localTracks)
  const likedIds = useLibraryStore((s) => s.likedIds)
  const toggleLike = useLibraryStore((s) => s.toggleLike)
  const refreshPlaylists = useLibraryStore((s) => s.refreshPlaylists)
  const refreshLikedIds = useLibraryStore((s) => s.refreshLikedIds)
  const setQueue = usePlayerStore((s) => s.setQueue)
  const addToQueue = usePlayerStore((s) => s.addToQueue)
  const playNext = usePlayerStore((s) => s.playNext)
  const currentTrack = usePlayerStore((s) => s.currentTrack)
  const isPlaying = usePlayerStore((s) => s.isPlaying)

  const [playlist, setPlaylist] = useState<Playlist | null>(null)
  const [tracks, setTracks] = useState<PlaylistTrack[]>([])
  const [loading, setLoading] = useState(true)
  const [renameOpen, setRenameOpen] = useState(false)
  const [renameValue, setRenameValue] = useState('')
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [dialogTrack, setDialogTrack] = useState<Track | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)

  const localById = useMemo(() => new Map(localTracks.map((t) => [t.id, t])), [localTracks])

  const reload = useCallback(async (): Promise<void> => {
    try {
      const snapshot = await api.playlists.list()
      const all = [...snapshot.playlists, ...snapshot.downloadFolders]
      setPlaylist(all.find((p) => p.id === playlistId) ?? null)
      const rows = await api.playlists.listTracks(playlistId)
      setTracks(rows)
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    } finally {
      setLoading(false)
    }
  }, [playlistId, pushToast])

  useEffect(() => {
    setLoading(true)
    void reload()
  }, [reload, likedIds])

  const sortKey = normalizePlaylistSort(settings?.last_playlist_sort?.[String(playlistId)])
  const sortedTracks: PlaylistTrack[] = useMemo(() => sortPlaylistTracks(tracks, sortKey), [tracks, sortKey])
  const tracksAsTracks: Track[] = useMemo(() => sortedTracks.map((t) => playlistTrackToTrack(t, localById)), [sortedTracks, localById])

  const playFrom = async (index: number): Promise<void> => {
    if (tracksAsTracks.length === 0) return
    try {
      await setQueue(tracksAsTracks, index, { sourceType: liked ? 'LIKED_SONGS' : 'PLAYLIST', sourceId: String(playlistId) })
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  const playShuffled = async (): Promise<void> => {
    if (tracksAsTracks.length === 0) return
    const shuffled = [...tracksAsTracks].sort(() => Math.random() - 0.5)
    try {
      await setQueue(shuffled, 0, { sourceType: liked ? 'LIKED_SONGS' : 'PLAYLIST', sourceId: String(playlistId) })
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  const onRename = async (): Promise<void> => {
    const name = renameValue.trim()
    if (!name) return
    try {
      await api.playlists.rename(playlistId, name)
      await refreshPlaylists()
      setRenameOpen(false)
      await reload()
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  const onDelete = async (): Promise<void> => {
    try {
      await api.playlists.remove(playlistId)
      await refreshPlaylists()
      setDeleteOpen(false)
      navigate({ name: 'library' })
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  const onDownloadPlaylist = async (): Promise<void> => {
    if (!playlist) return
    try {
      pushToast(`Downloading ${tracks.length} tracks from "${playlist.name}"…`)
      const res = await api.downloads.downloadPlaylist(playlistId, playlist.name)
      pushToast(
        `Downloaded ${res.completed}/${res.total} tracks${res.failed ? ` (${res.failed} failed)` : ''}`,
        res.failed > 0 ? 'info' : 'success'
      )
      await refreshPlaylists()
      await reload()
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  const onChangeSort = async (value: string): Promise<void> => {
    try {
      const map = { ...(settings?.last_playlist_sort ?? {}), [String(playlistId)]: value }
      await setSetting('last_playlist_sort', map)
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  const onChangeCover = async (): Promise<void> => {
    try {
      const res = await api.playlists.pickCover(playlistId)
      if (!res) return
      await refreshPlaylists()
      await reload()
      pushToast('Playlist cover updated', 'success')
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  const onClearCover = async (): Promise<void> => {
    try {
      await api.playlists.clearCover(playlistId)
      await refreshPlaylists()
      await reload()
      pushToast('Playlist cover reset')
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  const onRemoveTrack = async (track: PlaylistTrack): Promise<void> => {
    try {
      await api.playlists.removeTrack(playlistId, undefined, track.id)
      await refreshPlaylists()
      if (playlist?.isDownloadFolder) {
        await refreshLikedIds()
      }
      await reload()
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  if (loading) {
    return <div className="flex h-full items-center justify-center text-[13px] text-[var(--text-muted)]">Loading playlist…</div>
  }

  if (!playlist) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4">
        <EmptyState title="Playlist not found" action={<button type="button" onClick={() => navigate({ name: 'library' })} className="rounded-full bg-white/8 px-4 py-2 text-[13px]">Back to library</button>} />
      </div>
    )
  }

  const totalSec = tracks.reduce((a, t) => a + (t.durationSec ?? 0), 0)

  return (
    <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-6 px-8 py-8">
      <button type="button" onClick={() => navigate({ name: 'library' })} className="inline-flex w-fit items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-white">
        <ArrowLeft size={15} /> Library
      </button>

      <header className="flex flex-wrap items-end gap-6">
        {liked ? (
          <div className="flex h-[180px] w-[180px] items-center justify-center rounded-[26px] bg-gradient-to-br from-[#ff5c7a] to-[#7a3cff] shadow-2xl">
            <Heart size={72} className="fill-white text-white" />
          </div>
        ) : (
          <Artwork track={{ artworkPath: playlist.customCoverUri ?? null, thumbnailUrl: playlist.coverArtUrl }} className="h-[180px] w-[180px] rounded-[26px] shadow-2xl" iconSize={54} />
        )}
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[var(--accent)]">{liked ? 'Liked Songs' : playlist.isDownloadFolder ? 'Download folder' : 'Playlist'}</div>
          <h1 className="mt-1 truncate text-[34px] font-bold leading-tight" style={{ fontFamily: 'var(--font-display)' }}>
            {playlist.name}
          </h1>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
            {tracks.length} songs{totalSec > 0 ? ` · ${formatSeconds(totalSec)}` : ''}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => void playFrom(0)} disabled={tracks.length === 0} className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-[13px] font-semibold text-black transition-transform hover:scale-[1.02] disabled:opacity-40">
              <Play size={15} className="fill-current" /> Play
            </button>
            <button type="button" onClick={() => void playShuffled()} disabled={tracks.length === 0} className="inline-flex items-center gap-2 rounded-full bg-white/8 px-5 py-2.5 text-[13px] font-semibold text-white hover:bg-white/14 disabled:opacity-40">
              <Shuffle size={15} /> Shuffle
            </button>
            <button
              type="button"
              onClick={() => {
                tracksAsTracks.forEach((t) => addToQueue(t))
                pushToast('Added playlist to queue', 'success')
              }}
              disabled={tracks.length === 0}
              className="inline-flex items-center gap-2 rounded-full bg-white/8 px-5 py-2.5 text-[13px] font-semibold text-white hover:bg-white/14 disabled:opacity-40"
            >
              <ListMusic size={15} /> Add to queue
            </button>
            <button
              type="button"
              onClick={() => void onDownloadPlaylist()}
              disabled={tracks.length === 0 || playlist.isDownloadFolder}
              className="inline-flex items-center gap-2 rounded-full bg-white/8 px-5 py-2.5 text-[13px] font-semibold text-white hover:bg-white/14 disabled:opacity-40"
            >
              <Download size={15} /> Download
            </button>
            {!liked && !playlist.isDownloadFolder ? (
              <>
                <button
                  type="button"
                  onClick={() => void onChangeCover()}
                  className="inline-flex items-center gap-2 rounded-full bg-white/8 px-5 py-2.5 text-[13px] font-semibold text-white hover:bg-white/14"
                >
                  <ImagePlus size={14} /> Change cover
                </button>
                {playlist.customCoverUri ? (
                  <button
                    type="button"
                    onClick={() => void onClearCover()}
                    className="inline-flex items-center gap-2 rounded-full bg-white/8 px-5 py-2.5 text-[13px] font-semibold text-white hover:bg-white/14"
                  >
                    Reset cover
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    setRenameValue(playlist.name)
                    setRenameOpen(true)
                  }}
                  className="inline-flex items-center gap-2 rounded-full bg-white/8 px-5 py-2.5 text-[13px] font-semibold text-white hover:bg-white/14"
                >
                  <Pencil size={14} /> Rename
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteOpen(true)}
                  className="inline-flex items-center gap-2 rounded-full bg-white/8 px-5 py-2.5 text-[13px] font-semibold text-[#ff6b6d] hover:bg-[#ff4d4f]/15"
                >
                  <Trash2 size={14} /> Delete
                </button>
              </>
            ) : null}
          </div>
        </div>
      </header>

      <section>
        <SectionTitle
          action={
            <div className="flex items-center gap-2">
              <label htmlFor="playlist-sort" className="text-[11.5px] text-[var(--text-muted)]">
                Sort
              </label>
              <select
                id="playlist-sort"
                value={sortKey}
                onChange={(e) => void onChangeSort(e.target.value)}
                className="rounded-xl border border-[var(--border-alt)] bg-black/40 px-3 py-1.5 text-[12px] outline-none focus:border-[var(--accent)]/60"
              >
                {PLAYLIST_SORT_OPTIONS.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          }
        >
          Tracks
        </SectionTitle>
        {sortedTracks.length === 0 ? (
          <EmptyState
            icon={<PlayCircle size={30} />}
            title="This playlist is empty"
            subtitle={liked ? 'Like songs from anywhere and they will appear here.' : 'Use the ⋯ menu on any track to add it to this playlist.'}
          />
        ) : (
          <ul className="flex flex-col gap-0.5">
            {sortedTracks.map((pt, i) => {
              const track = tracksAsTracks[i]
              return (
                <TrackRow
                  key={pt.id}
                  track={track}
                  index={i}
                  active={currentTrack?.videoId === pt.videoId}
                  playing={isPlaying}
                  liked={likedIds.has(pt.videoId)}
                  onPlay={() => void playFrom(i)}
                  onToggleLike={liked ? undefined : () => void toggleLike(track).catch((e) => pushToast(String(e), 'error'))}
                  onAddToQueue={() => addToQueue(track)}
                    onPlayNext={() => playNext(track)}
                  onAddToPlaylist={() => {
                    setDialogTrack(track)
                    setDialogOpen(true)
                  }}
                  onDownload={() => {
                    void api.downloads.enqueue({
                      videoId: pt.videoId,
                      title: pt.title,
                      artist: pt.artist,
                      thumbnailUrl: pt.thumbnailUrl || null,
                      durationSec: pt.durationSec,
                      playlistName: playlist.name
                    })
                  }}
                  onRemove={() => void onRemoveTrack(pt)}
                />
              )
            })}
          </ul>
        )}
      </section>

      <Modal
        open={renameOpen}
        title="Rename playlist"
        onClose={() => setRenameOpen(false)}
        footer={
          <>
            <button type="button" onClick={() => setRenameOpen(false)} className="rounded-full bg-white/8 px-4 py-2 text-[13px]">
              Cancel
            </button>
            <button type="button" onClick={() => void onRename()} className="rounded-full bg-[var(--accent)] px-4 py-2 text-[13px] font-semibold text-black">
              Save
            </button>
          </>
        }
      >
        <input
          autoFocus
          type="text"
          value={renameValue}
          onChange={(e) => setRenameValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void onRename()
          }}
          className="w-full rounded-xl border border-[var(--border-alt)] bg-black/30 px-3.5 py-2.5 text-[14px] outline-none focus:border-[var(--accent)]/60"
        />
      </Modal>

      <Modal
        open={deleteOpen}
        title="Delete playlist?"
        onClose={() => setDeleteOpen(false)}
        footer={
          <>
            <button type="button" onClick={() => setDeleteOpen(false)} className="rounded-full bg-white/8 px-4 py-2 text-[13px]">
              Cancel
            </button>
            <button type="button" onClick={() => void onDelete()} className="rounded-full bg-[#ff4d4f] px-4 py-2 text-[13px] font-semibold text-white">
              Delete
            </button>
          </>
        }
      >
        <p className="text-[13.5px] text-[var(--text-secondary)]">
          "{playlist.name}" and its {tracks.length} track entries will be removed. Downloaded files on disk are not deleted.
        </p>
      </Modal>

      <AddToPlaylistDialog open={dialogOpen} track={dialogTrack} onClose={() => setDialogOpen(false)} />
    </div>
  )
}
