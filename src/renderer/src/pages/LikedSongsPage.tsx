import { useEffect, useState } from 'react'
import { api } from '../api/obsidian'
import { PlaylistPage } from './PlaylistPage'
import { useAppStore } from '../stores/appStore'

export function LikedSongsPage() {
  const [likedId, setLikedId] = useState<number | null>(null)
  const pushToast = useAppStore((s) => s.pushToast)

  useEffect(() => {
    api.playlists
      .ensureLikedSongs()
      .then(setLikedId)
      .catch((error) => pushToast(error instanceof Error ? error.message : String(error), 'error'))
  }, [pushToast])

  if (likedId == null) {
    return <div className="flex h-full items-center justify-center text-[13px] text-[var(--text-muted)]">Loading liked songs…</div>
  }
  return <PlaylistPage playlistId={likedId} liked />
}
