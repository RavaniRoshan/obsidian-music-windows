import { useState } from 'react'
import { Check, Plus } from 'lucide-react'
import type { Track } from '@shared/types'
import { api } from '../api/obsidian'
import { useAppStore } from '../stores/appStore'
import { useLibraryStore } from '../stores/libraryStore'
import { Modal, Spinner } from './ui'

export function AddToPlaylistDialog({ open, track, onClose }: { open: boolean; track: Track | null; onClose: () => void }) {
  const playlists = useLibraryStore((s) => s.playlists.playlists)
  const refreshPlaylists = useLibraryStore((s) => s.refreshPlaylists)
  const pushToast = useAppStore((s) => s.pushToast)
  const [newName, setNewName] = useState('')
  const [busy, setBusy] = useState(false)

  const addTo = async (playlistId: number, playlistName: string): Promise<void> => {
    if (!track || busy) return
    setBusy(true)
    try {
      const result = await api.playlists.addTrack(playlistId, track)
      await refreshPlaylists()
      if (result === -1) pushToast(`Already in "${playlistName}"`)
      else pushToast(`Added to "${playlistName}"`, 'success')
      onClose()
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    } finally {
      setBusy(false)
    }
  }

  const createAndAdd = async (): Promise<void> => {
    const name = newName.trim()
    if (!name) return
    setBusy(true)
    try {
      const id = await api.playlists.create(name)
      await refreshPlaylists()
      setNewName('')
      if (track) await addTo(id, name)
      else onClose()
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
      setBusy(false)
    }
  }

  return (
    <Modal open={open} title="Add to playlist" onClose={onClose}>
      {track ? (
        <div className="mb-4 rounded-xl bg-white/5 px-3 py-2 text-[13px]">
          <span className="font-medium">{track.title}</span>
          <span className="text-[var(--text-muted)]"> · {track.artist}</span>
        </div>
      ) : null}

      <div className="max-h-[300px] overflow-y-auto">
        <ul className="flex flex-col gap-1">
          {playlists.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                disabled={busy || !track}
                onClick={() => void addTo(p.id, p.name)}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-[13.5px] transition-colors hover:bg-white/6 disabled:opacity-50"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/8 text-[var(--accent)]">
                  {p.isLikedSongs ? <Check size={15} /> : <Plus size={15} />}
                </span>
                <span className="flex-1 truncate">{p.name}</span>
                <span className="text-[11.5px] text-[var(--text-muted)]">{p.trackCount}</span>
              </button>
            </li>
          ))}
          {playlists.length === 0 ? (
            <li className="px-3 py-2 text-[13px] text-[var(--text-muted)]">No playlists yet — create one below.</li>
          ) : null}
        </ul>
      </div>

      <div className="mt-4 flex items-center gap-2 border-t border-[var(--border-alt)] pt-4">
        <input
          type="text"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void createAndAdd()
          }}
          placeholder="New playlist name"
          className="flex-1 rounded-xl border border-[var(--border-alt)] bg-black/30 px-3.5 py-2.5 text-[13.5px] outline-none placeholder:text-[var(--text-muted)] focus:border-[var(--accent)]/60"
        />
        <button
          type="button"
          disabled={busy || !newName.trim()}
          onClick={() => void createAndAdd()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-[13px] font-semibold text-black transition-opacity disabled:opacity-40"
        >
          {busy ? <Spinner size={14} /> : <Plus size={15} />}
          Create
        </button>
      </div>
    </Modal>
  )
}
