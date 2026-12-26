import { useMemo, useState } from 'react'
import { Disc3, FolderOpen, Heart, ListMusic, Music2, Play, Plus, RefreshCw, Upload } from 'lucide-react'
import { api } from '../api/obsidian'
import { useAppStore } from '../stores/appStore'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlayerStore } from '../stores/playerStore'
import { TrackRow } from '../components/TrackRow'
import { AddToPlaylistDialog } from '../components/AddToPlaylistDialog'
import { LibraryImportBar } from '../components/LibraryImportBar'
import { ActiveDownloads } from '../components/ActiveDownloads'
import { useDownloadStore } from '../stores/downloadStore'
import { Artwork } from '../components/Artwork'
import { EmptyState, SectionTitle } from '../components/ui'
import { classNames } from '../lib/format'
import { localTrackToTrack } from '../lib/track'
import { favoriteArtistTitle, isFavoriteArtistEntry, sortFavoriteArtistEntries } from '@shared/playlists'
import type { Track } from '@shared/types'

function normalizePath(p: string): string {
  return p.toLowerCase().replace(/\\/g, '/').replace(/\/+$/, '')
}

export function LibraryPage() {
  const navigate = useAppStore((s) => s.navigate)
  const pushToast = useAppStore((s) => s.pushToast)
  const localTracks = useLibraryStore((s) => s.localTracks)
  const localFolders = useLibraryStore((s) => s.localFolders)
  const playlists = useLibraryStore((s) => s.playlists)
  const likedIds = useLibraryStore((s) => s.likedIds)
  const scanning = useLibraryStore((s) => s.scanning)
  const scanProgressText = useLibraryStore((s) => s.scanProgressText)
  const toggleLike = useLibraryStore((s) => s.toggleLike)
  const importFolderAsPlaylist = useLibraryStore((s) => s.importFolderAsPlaylist)
  const pickAndAddFolder = useLibraryStore((s) => s.pickAndAddFolder)
  const scan = useLibraryStore((s) => s.scan)
  const removeFolder = useLibraryStore((s) => s.removeFolder)
  const refreshPlaylists = useLibraryStore((s) => s.refreshPlaylists)
  const setQueue = usePlayerStore((s) => s.setQueue)
  const addToQueue = usePlayerStore((s) => s.addToQueue)
  const playNext = usePlayerStore((s) => s.playNext)
  const currentTrack = usePlayerStore((s) => s.currentTrack)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const enqueueDownload = useDownloadStore((s) => s.enqueue)

  const [selectedFolder, setSelectedFolder] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const [dialogTrack, setDialogTrack] = useState<Track | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [newPlaylistName, setNewPlaylistName] = useState('')
  const [creatingPlaylist, setCreatingPlaylist] = useState(false)

  const visibleTracks = useMemo(() => {
    const q = filter.trim().toLowerCase()
    const root = selectedFolder ? normalizePath(selectedFolder) : null
    return localTracks.filter((t) => {
      if (root) {
        const p = normalizePath(t.path)
        if (!(p === root || p.startsWith(root + '/'))) return false
      }
      if (!q) return true
      return `${t.title} ${t.artist} ${t.album ?? ''}`.toLowerCase().includes(q)
    })
  }, [localTracks, selectedFolder, filter])

  const visibleTracksAsTracks: Track[] = useMemo(() => visibleTracks.map(localTrackToTrack), [visibleTracks])

  const favoriteArtists = useMemo(
    () => sortFavoriteArtistEntries(playlists.playlists.filter(isFavoriteArtistEntry)),
    [playlists.playlists]
  )
  const regularPlaylists = useMemo(
    () => playlists.playlists.filter((p) => !isFavoriteArtistEntry(p)),
    [playlists.playlists]
  )

  const onOpenFavoriteArtist = async (name: string): Promise<void> => {
    try {
      const artist = await api.yt.resolveArtist(name)
      if (artist) navigate({ name: 'artist', browseId: artist.videoId })
      else pushToast(`Could not find "${name}" on YouTube Music`, 'error')
    } catch (e) {
      pushToast(e instanceof Error ? e.message : String(e), 'error')
    }
  }

  const onAddFolder = async (): Promise<void> => {
    try {
      const picked = await pickAndAddFolder()
      if (!picked) return
      await scan()
      pushToast('Folder added and scanned', 'success')
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  const onRescan = async (): Promise<void> => {
    try {
      await scan()
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  const onImportFolderAsPlaylist = async (folderPath: string): Promise<void> => {
    try {
      const id = await importFolderAsPlaylist(folderPath)
      pushToast('Imported folder as playlist', 'success')
      navigate({ name: 'playlist', playlistId: id })
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  const onRemoveFolder = async (folderPath: string): Promise<void> => {
    try {
      await removeFolder(folderPath)
      if (selectedFolder === folderPath) setSelectedFolder(null)
      pushToast('Folder removed from library')
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  const onCreatePlaylist = async (): Promise<void> => {
    const name = newPlaylistName.trim()
    if (!name) return
    setCreatingPlaylist(true)
    try {
      await api.playlists.create(name)
      await refreshPlaylists()
      setNewPlaylistName('')
      pushToast(`Created playlist "${name}"`, 'success')
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    } finally {
      setCreatingPlaylist(false)
    }
  }

  const playTracks = async (tracks: Track[], index: number): Promise<void> => {
    if (tracks.length === 0) return
    try {
      await setQueue(tracks, index, { sourceType: 'LOCAL' })
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  const toggleRowLike = (track: Track): void => {
    void toggleLike(track).catch((e) => pushToast(e instanceof Error ? e.message : String(e), 'error'))
  }

  return (
    <div className="mx-auto flex w-full max-w-[1240px] flex-col gap-7 px-8 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold" style={{ fontFamily: 'var(--font-display)' }}>
            Library
          </h1>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
            {localTracks.length} local tracks · {regularPlaylists.length} playlists · {localFolders.length} folders
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-full border border-[var(--border-alt)] bg-black/30 px-2 py-1">
            <input
              type="text"
              value={newPlaylistName}
              onChange={(e) => setNewPlaylistName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void onCreatePlaylist()
              }}
              placeholder="New playlist"
              className="w-[140px] bg-transparent px-2 py-1 text-[12.5px] outline-none placeholder:text-[var(--text-muted)]"
            />
            <button
              type="button"
              disabled={creatingPlaylist || !newPlaylistName.trim()}
              onClick={() => void onCreatePlaylist()}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-3 py-1.5 text-[12px] font-semibold text-black disabled:opacity-40"
            >
              <Plus size={13} /> Create
            </button>
          </div>
          <button
            type="button"
            onClick={() => void onAddFolder()}
            className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-white transition-colors hover:bg-white/14"
          >
            <Upload size={14} /> Add folder
          </button>
          <button
            type="button"
            disabled={scanning || localFolders.length === 0}
            onClick={() => void onRescan()}
            className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-white transition-colors hover:bg-white/14 disabled:opacity-40"
          >
            <RefreshCw size={14} className={scanning ? 'animate-spin-slow' : ''} /> {scanning ? 'Scanning…' : 'Rescan'}
          </button>
        </div>
      </div>

      {scanProgressText ? <div className="rounded-xl border border-[var(--border)] bg-black/25 px-4 py-2 text-[12px] text-[var(--text-secondary)]">{scanProgressText}</div> : null}

      <LibraryImportBar />
      <ActiveDownloads />

      {/* Collections */}
      <section>
        <SectionTitle>Collections</SectionTitle>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          <button
            type="button"
            onClick={() => navigate({ name: 'liked' })}
            className="card group flex items-center gap-4 p-4 text-left transition-colors hover:border-[#ff5c7a]/40 hover:bg-[var(--bg-surface-2)]"
          >
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[#ff5c7a] to-[#7a3cff] text-white shadow-lg">
              <Heart size={24} className="fill-white" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-semibold">Liked Songs</span>
              <span className="block text-[12px] text-[var(--text-secondary)]">{likedIds.size} songs</span>
            </span>
          </button>

          {regularPlaylists
            .filter((p) => !p.isLikedSongs)
            .map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => navigate({ name: 'playlist', playlistId: p.id })}
                className="card group flex items-center gap-4 p-4 text-left transition-colors hover:border-[var(--accent)]/40 hover:bg-[var(--bg-surface-2)]"
              >
                <Artwork track={{ thumbnailUrl: p.coverArtUrl }} className="h-14 w-14 rounded-2xl" iconSize={22} />
                <span className="min-w-0">
                  <span className="block truncate text-[15px] font-semibold">{p.name}</span>
                  <span className="block text-[12px] text-[var(--text-secondary)]">
                    {p.trackCount} songs{p.isDownloadFolder ? ' · Downloads' : ''}
                  </span>
                </span>
              </button>
            ))}

          {localFolders.map((f) => {
            const active = selectedFolder === f.path
            const folderName = f.path.split(/[\\/]/).filter(Boolean).pop() ?? f.path
            return (
              <div
                key={f.path}
                className={classNames(
                  'card group flex items-center gap-3 p-4 transition-colors',
                  active ? 'border-[var(--accent)]/50 bg-[var(--bg-surface-2)]' : 'hover:border-[var(--accent)]/30 hover:bg-[var(--bg-surface-2)]'
                )}
              >
                <button type="button" onClick={() => setSelectedFolder(active ? null : f.path)} className="flex min-w-0 flex-1 items-center gap-4 text-left">
                  <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/6 text-[var(--accent)]">
                    <FolderOpen size={24} />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-semibold">{folderName}</span>
                    <span className="block truncate text-[12px] text-[var(--text-secondary)]">{f.trackCount ?? 0} tracks · Local folder</span>
                  </span>
                </button>
                <div className="flex shrink-0 flex-col gap-1">
                  <button
                    type="button"
                    title="Import as playlist"
                    onClick={() => void onImportFolderAsPlaylist(f.path)}
                    className="rounded-lg bg-white/6 px-2 py-1 text-[10.5px] font-medium text-[var(--text-secondary)] hover:bg-white/12 hover:text-white"
                  >
                    → Playlist
                  </button>
                  <button
                    type="button"
                    title="Remove folder from library"
                    onClick={() => void onRemoveFolder(f.path)}
                    className="rounded-lg bg-white/6 px-2 py-1 text-[10.5px] font-medium text-[var(--text-secondary)] hover:bg-[#ff4d4f]/20 hover:text-[#ff6b6d]"
                  >
                    Remove
                  </button>
                </div>
              </div>
            )
          })}

          {playlists.downloadFolders.map((p) => (
            <button
              key={`dl-${p.id}`}
              type="button"
              onClick={() => navigate({ name: 'playlist', playlistId: p.id })}
              className="card group flex items-center gap-4 p-4 text-left transition-colors hover:border-[var(--accent)]/40 hover:bg-[var(--bg-surface-2)]"
            >
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/6 text-[var(--accent)]">
                <Disc3 size={24} />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[15px] font-semibold">{p.name}</span>
                <span className="block text-[12px] text-[var(--text-secondary)]">{p.trackCount} downloaded</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Favorite artists */}
      {favoriteArtists.length > 0 ? (
        <section>
          <SectionTitle>Favorite artists</SectionTitle>
          <div className="flex flex-wrap gap-2">
            {favoriteArtists.map((artist) => (
              <button
                key={artist.id}
                type="button"
                title={`Open ${favoriteArtistTitle(artist)}`}
                onClick={() => void onOpenFavoriteArtist(favoriteArtistTitle(artist))}
                className="flex w-[150px] flex-col items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--bg-surface-1)] p-3 text-center transition-colors hover:border-[var(--accent)]/40 hover:bg-[var(--bg-surface-2)]"
              >
                <Artwork
                  track={{ artworkPath: artist.customCoverUri ?? null, thumbnailUrl: artist.coverArtUrl }}
                  className="h-[110px] w-[110px] rounded-full"
                  iconSize={28}
                />
                <span className="w-full truncate text-[12.5px] font-semibold">{favoriteArtistTitle(artist)}</span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {/* Local tracks */}
      <section>
        <SectionTitle
          action={
            <div className="flex items-center gap-2">
              {selectedFolder ? (
                <button
                  type="button"
                  onClick={() => setSelectedFolder(null)}
                  className="rounded-full bg-white/8 px-3 py-1 text-[11.5px] text-[var(--text-secondary)] hover:text-white"
                >
                  Showing: {selectedFolder.split(/[\\/]/).filter(Boolean).pop()} ✕
                </button>
              ) : null}
              <input
                type="text"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter local tracks…"
                className="w-[220px] rounded-full border border-[var(--border-alt)] bg-black/30 px-3.5 py-1.5 text-[12.5px] outline-none placeholder:text-[var(--text-muted)] focus:border-[var(--accent)]/60"
              />
            </div>
          }
        >
          Local tracks {visibleTracks.length > 0 ? <span className="ml-1 text-[12px] font-normal text-[var(--text-muted)]">({visibleTracks.length})</span> : null}
        </SectionTitle>

        {visibleTracks.length === 0 ? (
          <EmptyState
            icon={<Music2 size={30} />}
            title={localTracks.length === 0 ? 'No local tracks yet' : 'No tracks match this filter'}
            subtitle={localTracks.length === 0 ? 'Add a folder with mp3, m4a, flac, ogg, opus, wav, aac or webm files.' : undefined}
            action={
              localTracks.length === 0 ? (
                <button type="button" onClick={() => void onAddFolder()} className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-[12.5px] font-semibold text-black">
                  <Upload size={14} /> Add folder
                </button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="mb-2 flex items-center gap-2">
              <button
                type="button"
                onClick={() => void playTracks(visibleTracksAsTracks, 0)}
                className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-[12.5px] font-semibold text-black"
              >
                <Play size={14} className="fill-current" /> Play all
              </button>
              <button
                type="button"
                onClick={() => {
                  visibleTracksAsTracks.slice(0, 100).forEach((t) => addToQueue(t))
                  pushToast('Added to queue', 'success')
                }}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-1.5 text-[12.5px] font-semibold text-white hover:bg-white/14"
              >
                <ListMusic size={14} /> Add all to queue
              </button>
            </div>
            <ul className="flex flex-col gap-0.5">
              {visibleTracks.slice(0, 500).map((t, i) => {
                const track = visibleTracksAsTracks[i]
                return (
                  <TrackRow
                    key={t.id}
                    track={track}
                    index={i}
                    active={currentTrack?.videoId === t.id}
                    playing={isPlaying}
                    liked={likedIds.has(t.id)}
                    onPlay={() => void playTracks(visibleTracksAsTracks, i)}
                    onToggleLike={() => toggleRowLike(track)}
                    onAddToQueue={() => addToQueue(track)}
                    onPlayNext={() => playNext(track)}
                    onAddToPlaylist={() => {
                      setDialogTrack(track)
                      setDialogOpen(true)
                    }}
                    onDownload={() => {
                      void enqueueDownload({
                        videoId: t.id,
                        title: t.title,
                        artist: t.artist,
                        thumbnailUrl: null,
                        album: t.album,
                        durationSec: t.durationSec,
                        playlistName: 'Downloads'
                      })
                    }}
                  />
                )
              })}
            </ul>
            {visibleTracks.length > 500 ? (
              <div className="mt-2 text-center text-[11.5px] text-[var(--text-muted)]">Showing the first 500 tracks. Use the filter to narrow down.</div>
            ) : null}
          </>
        )}
      </section>

      <AddToPlaylistDialog open={dialogOpen} track={dialogTrack} onClose={() => setDialogOpen(false)} />
    </div>
  )
}
