/**
 * Shared playlist helpers ported from the Android app:
 * - features/library/PlaylistScreen.kt (SongSort + sortedWithOrder)
 * - features/library/FavoriteArtistEntries.kt + PlaylistRepository.ARTIST_FAVORITE_PREFIX
 */

export type PlaylistSortKey = 'DEFAULT' | 'TITLE_ASC' | 'TITLE_DESC' | 'DATE_ADDED_DESC' | 'DATE_ADDED_ASC'

export const PLAYLIST_SORT_OPTIONS: { key: PlaylistSortKey; label: string }[] = [
  { key: 'DEFAULT', label: 'Default' },
  { key: 'TITLE_ASC', label: 'Title (A–Z)' },
  { key: 'TITLE_DESC', label: 'Title (Z–A)' },
  { key: 'DATE_ADDED_DESC', label: 'Date added (newest)' },
  { key: 'DATE_ADDED_ASC', label: 'Date added (oldest)' }
]

export function normalizePlaylistSort(raw: string | null | undefined): PlaylistSortKey {
  const found = PLAYLIST_SORT_OPTIONS.find((o) => o.key === String(raw ?? '').toUpperCase())
  return found?.key ?? 'DEFAULT'
}

/** Port of PlaylistScreen.kt sortedWithOrder. */
export function sortPlaylistTracks<T extends { title: string; timestamp: number }>(tracks: T[], sort: string | null | undefined): T[] {
  const key = normalizePlaylistSort(sort)
  const indexed = tracks.map((value, index) => ({ value, index }))
  switch (key) {
    case 'TITLE_ASC':
      return [...tracks].sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'accent' }))
    case 'TITLE_DESC':
      return [...tracks].sort((a, b) => b.title.localeCompare(a.title, undefined, { sensitivity: 'accent' }))
    case 'DATE_ADDED_ASC':
      return indexed.sort((a, b) => a.value.timestamp - b.value.timestamp || a.index - b.index).map((x) => x.value)
    case 'DATE_ADDED_DESC':
      return indexed.sort((a, b) => b.value.timestamp - a.value.timestamp || b.index - a.index).map((x) => x.value)
    case 'DEFAULT':
    default:
      return tracks
  }
}

export const ARTIST_FAVORITE_PREFIX = 'artist:'

/** Port of PlaylistRepository.artistFavoriteTag. */
export function artistFavoriteTag(name: string): string {
  return `${ARTIST_FAVORITE_PREFIX}${(name ?? '').trim().toLowerCase()}`
}

/** Port of FavoriteArtistEntries.isFavoriteArtistEntry. */
export function isFavoriteArtistEntry(playlist: { spotifyPlaylistId: string | null }): boolean {
  return !!playlist.spotifyPlaylistId && playlist.spotifyPlaylistId.startsWith(ARTIST_FAVORITE_PREFIX)
}

/** Port of FavoriteArtistEntries.favoriteArtistTitle (strips the " (Artist)" suffix). */
export function favoriteArtistTitle(playlist: { name: string }): string {
  const stripped = playlist.name.replace(/\s*\(Artist\)\s*$/i, '')
  return stripped.trim() || playlist.name
}

/** Sort key helper for favourite artist entries (alphabetical, like FavoriteArtistEntries). */
export function sortFavoriteArtistEntries<T extends { name: string }>(entries: T[]): T[] {
  return [...entries].sort((a, b) => favoriteArtistTitle(a).toLowerCase().localeCompare(favoriteArtistTitle(b).toLowerCase()))
}
