import { useEffect, useState } from 'react'
import { ArrowLeft, CalendarDays, ExternalLink, Heart, Music2, Play, User } from 'lucide-react'
import type { Track } from '@shared/types'
import type { YTArtistResult } from '@shared/youtube'
import type { ArtistShowsResult } from '@shared/shows'
import { artistFavoriteTag } from '@shared/playlists'
import { api } from '../api/obsidian'
import { useAppStore } from '../stores/appStore'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlayerStore } from '../stores/playerStore'
import { Artwork } from '../components/Artwork'
import { BrowseCard } from '../components/BrowseCard'
import { EmptyState, SectionTitle, Spinner } from '../components/ui'
import { TrackRow } from '../components/TrackRow'
import { playTracks, playableTracks, recordSearchPick, toggleTrackLike } from '../lib/actions'
import { useAddToPlaylistDialog } from '../hooks/useAddToPlaylistDialog'

export function ArtistPage({ browseId }: { browseId: string }) {
  const navigate = useAppStore((s) => s.navigate)
  const pushToast = useAppStore((s) => s.pushToast)
  const likedIds = useLibraryStore((s) => s.likedIds)
  const playlistsSnapshot = useLibraryStore((s) => s.playlists)
  const refreshPlaylists = useLibraryStore((s) => s.refreshPlaylists)
  const currentTrack = usePlayerStore((s) => s.currentTrack)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const addToQueue = usePlayerStore((s) => s.addToQueue)
  const playNext = usePlayerStore((s) => s.playNext)
  const { openFor: openAddToPlaylist, dialog: addToPlaylistDialog } = useAddToPlaylistDialog()

  const [data, setData] = useState<YTArtistResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [shows, setShows] = useState<ArtistShowsResult | null>(null)
  const [showsLoading, setShowsLoading] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    api.yt
      .artist(browseId)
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

  useEffect(() => {
    const artistName = data?.name
    if (!artistName) return
    let cancelled = false
    setShows(null)
    setShowsLoading(true)
    api.yt
      .shows(artistName)
      .then((res) => {
        if (!cancelled) setShows(res)
      })
      .catch(() => {
        if (!cancelled) setShows(null)
      })
      .finally(() => {
        if (!cancelled) setShowsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [data?.name])

  const isFavoriteArtist = !!data?.name && playlistsSnapshot.playlists.some((p) => p.spotifyPlaylistId === artistFavoriteTag(data.name))

  const onToggleFavoriteArtist = async (): Promise<void> => {
    if (!data) return
    try {
      const res = await api.playlists.toggleFavoriteArtist(data.name, data.thumbnailUrl)
      await refreshPlaylists()
      pushToast(res.isFavorite ? `Added ${data.name} to favorite artists` : `Removed ${data.name} from favorite artists`, 'success')
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  const openTrack = (track: Track): void => {
    if (track.type === 'album') navigate({ name: 'album', browseId: track.videoId })
    else if (track.type === 'artist') navigate({ name: 'artist', browseId: track.videoId })
    else if (track.type === 'playlist') navigate({ name: 'remote_playlist', browseId: track.videoId })
  }

  const topSongs = data?.sections.find((s) => /top|popular/i.test(s.title))?.tracks ?? data?.sections[0]?.tracks ?? []
  const otherSections = data?.sections.filter((s) => s !== data.sections[0]) ?? []

  return (
    <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-7 px-8 py-8">
      <button type="button" onClick={() => navigate({ name: 'search' })} className="inline-flex w-fit items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-white">
        <ArrowLeft size={15} /> Search
      </button>

      {loading ? (
        <div className="flex items-center gap-2 text-[13px] text-[var(--text-muted)]">
          <Spinner size={16} /> Loading artist…
        </div>
      ) : error ? (
        <EmptyState icon={<User size={32} />} title="Could not load artist" subtitle={error} />
      ) : data ? (
        <>
          <header className="flex items-center gap-6">
            <Artwork track={{ thumbnailUrl: data.thumbnailUrl }} className="h-[168px] w-[168px] rounded-full shadow-2xl" iconSize={54} />
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[var(--accent)]">Artist</div>
              <h1 className="mt-1 truncate text-[36px] font-bold leading-tight" style={{ fontFamily: 'var(--font-display)' }}>
                {data.name}
              </h1>
              <p className="mt-1 text-[13px] text-[var(--text-secondary)]">{data.sections.reduce((a, s) => a + s.tracks.length, 0)} items across {data.sections.length} shelves</p>
              <button
                type="button"
                onClick={() => void onToggleFavoriteArtist()}
                className={
                  isFavoriteArtist
                    ? 'mt-3 inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-white/16'
                    : 'mt-3 inline-flex items-center gap-2 rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-white/14'
                }
              >
                <Heart size={14} className={isFavoriteArtist ? 'fill-[#ff5c7a] text-[#ff5c7a]' : ''} />
                {isFavoriteArtist ? 'Favorite artist' : 'Add to favorite artists'}
              </button>
            </div>
          </header>

          {topSongs.length > 0 ? (
            <section>
              <SectionTitle
                action={
                  <button
                    type="button"
                    onClick={() => {
                      const list = playableTracks(topSongs)
                      if (list[0]) recordSearchPick(list[0])
                      void playTracks(list, 0, { sourceType: 'ARTIST', sourceId: browseId })
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-[12.5px] font-semibold text-black"
                  >
                    <Play size={13} className="fill-current" /> Play top songs
                  </button>
                }
              >
                Popular
              </SectionTitle>
              <ul className="flex flex-col gap-0.5">
                {topSongs.map((t, i) => (
                  <TrackRow
                    key={`${t.videoId}-${i}`}
                    track={t}
                    index={i}
                    active={currentTrack?.videoId === t.videoId}
                    playing={isPlaying}
                    liked={likedIds.has(t.videoId)}
                    onPlay={() => {
                      const list = playableTracks(topSongs)
                      const idx = list.findIndex((x) => x.videoId === t.videoId)
                      recordSearchPick(t)
                      void playTracks(list, idx >= 0 ? idx : 0, { sourceType: 'ARTIST', sourceId: browseId })
                    }}
                    onToggleLike={() => void toggleTrackLike(t)}
                    onAddToQueue={() => addToQueue(t)}
                    onPlayNext={() => playNext(t)}
                    onAddToPlaylist={() => openAddToPlaylist(t)}
                  />
                ))}
              </ul>
            </section>
          ) : null}

          {showsLoading && !shows ? (
            <section>
              <SectionTitle>Upcoming shows</SectionTitle>
              <div className="text-[12.5px] text-[var(--text-muted)]">Checking Songkick…</div>
            </section>
          ) : null}

          {shows && shows.shows.length > 0 ? (
            <section>
              <SectionTitle
                action={
                  shows.artistUrl ? (
                    <button
                      type="button"
                      onClick={() => void api.openExternal(shows.artistUrl as string)}
                      className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--accent)] hover:underline"
                    >
                      Songkick <ExternalLink size={11} />
                    </button>
                  ) : undefined
                }
              >
                Upcoming shows <span className="ml-1 text-[12px] font-normal text-[var(--text-muted)]">({shows.shows.length})</span>
              </SectionTitle>
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                {shows.shows.map((show) => (
                  <div key={show.id} className="card flex items-center gap-3 p-3">
                    <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-2xl bg-[var(--accent)]/12 text-[var(--accent-light)]">
                      <span className="text-[10px] font-semibold uppercase tracking-wider">{show.badgeMonth}</span>
                      <span className="text-[19px] font-bold leading-none">{show.badgeDay}</span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13.5px] font-semibold">{show.venueName}</div>
                      <div className="truncate text-[12px] text-[var(--text-secondary)]">{show.city}{show.region ? `, ${show.region}` : ''}{show.country ? `, ${show.country}` : ''}</div>
                      <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                        <CalendarDays size={11} /> {show.formattedFullDateTime}
                        {show.formattedTime ? ` · ${show.formattedTime}` : ''}
                        {show.isCancelledOrPostponed ? <span className="ml-1 text-[#ff8a8c]">{show.statusLabel}</span> : null}
                      </div>
                    </div>
                    {show.ticketUrl ? (
                      <button
                        type="button"
                        onClick={() => void api.openExternal(show.ticketUrl as string)}
                        className="shrink-0 rounded-full bg-white/8 px-3.5 py-1.5 text-[12px] font-semibold text-white hover:bg-white/14"
                      >
                        Tickets
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {otherSections.map((section) => (
            <section key={section.id}>
              <SectionTitle>{section.title}</SectionTitle>
              <div className="flex flex-wrap gap-1">
                {section.tracks.map((t, i) => (
                  <BrowseCard key={`${t.videoId}-${i}`} track={t} onClick={() => openTrack(t)} />
                ))}
              </div>
            </section>
          ))}

          {data.sections.length === 0 ? <EmptyState icon={<Music2 size={30} />} title="Nothing to show for this artist" /> : null}
        </>
      ) : null}
      {addToPlaylistDialog}
    </div>
  )
}
