import { useState } from 'react'
import { Download, FileJson, Link2, RefreshCw, Save, Upload } from 'lucide-react'
import type { Track } from '@shared/types'
import { api } from '../api/obsidian'
import { useAppStore } from '../stores/appStore'
import { useLibraryStore } from '../stores/libraryStore'
import { useAddToPlaylistDialog } from '../hooks/useAddToPlaylistDialog'
import { Modal, Spinner } from './ui'

function cleanError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

export function LibraryImportBar() {
  const pushToast = useAppStore((s) => s.pushToast)
  const navigate = useAppStore((s) => s.navigate)
  const refreshPlaylists = useLibraryStore((s) => s.refreshPlaylists)
  const youtubeAccount = useAppStore((s) => s.youtubeAccount)
  const youtubeSyncing = useAppStore((s) => s.youtubeSyncing)
  const syncYouTubeLibrary = useAppStore((s) => s.syncYouTubeLibrary)
  const { openFor: openAddToPlaylist, dialog: addToPlaylistDialog } = useAddToPlaylistDialog()

  const [modalKind, setModalKind] = useState<'youtube' | 'spotify' | null>(null)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [statusText, setStatusText] = useState<string | null>(null)

  const closeModal = (): void => {
    if (busy) return
    setModalKind(null)
    setInput('')
    setError(null)
    setStatusText(null)
  }

  const runImport = async (): Promise<void> => {
    const links = input
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0)
    if (links.length === 0 || !modalKind) return
    setBusy(true)
    setError(null)
    setStatusText(modalKind === 'youtube' ? 'Importing from YouTube…' : 'Matching Spotify tracks on YouTube Music…')
    let lastPlaylistId: number | null = null
    let importedPlaylists = 0
    let failed = 0
    const singleTracks: Track[] = []
    const errors: string[] = []
    try {
      for (let i = 0; i < links.length; i++) {
        const link = links[i]
        setStatusText(
          links.length > 1
            ? `${modalKind === 'youtube' ? 'Importing from YouTube' : 'Matching Spotify tracks'} (${i + 1}/${links.length})…`
            : modalKind === 'youtube'
              ? 'Importing from YouTube…'
              : 'Matching Spotify tracks on YouTube Music…'
        )
        try {
          const res = modalKind === 'youtube' ? await api.imports.youtube(link) : await api.imports.spotify(link)
          if (res.kind === 'playlist') {
            lastPlaylistId = res.playlistId
            importedPlaylists++
          } else {
            singleTracks.push(res.track)
          }
        } catch (e) {
          failed++
          errors.push(`${link.slice(0, 40)}: ${cleanError(e)}`)
        }
      }
      await refreshPlaylists()

      // Every link failed → keep the dialog open with the error so the input can be fixed
      if (importedPlaylists === 0 && singleTracks.length === 0) {
        setError(errors[0] ?? 'Import failed')
        return
      }

      // Multiple single tracks → one playlist; exactly one → the "Add to playlist" dialog
      if (singleTracks.length > 1) {
        const name = modalKind === 'youtube' ? 'Imported tracks' : 'Spotify imports'
        const id = await api.playlists.create(name)
        for (const t of singleTracks) await api.playlists.addTrack(id, t)
        await refreshPlaylists()
        lastPlaylistId = id
      }

      if (importedPlaylists > 0) {
        pushToast(importedPlaylists === 1 ? 'Imported 1 playlist' : `Imported ${importedPlaylists} playlists`, 'success')
      }
      if (failed > 0) pushToast(`${failed} link(s) failed: ${errors[0]}`, 'error')

      setBusy(false)
      closeModal()
      if (lastPlaylistId != null) {
        navigate({ name: 'playlist', playlistId: lastPlaylistId })
      } else if (singleTracks.length === 1) {
        openAddToPlaylist(singleTracks[0])
      }
    } finally {
      setBusy(false)
      setStatusText(null)
    }
  }

  const onImportBackup = async (): Promise<void> => {
    try {
      const picked = await api.imports.pickBackupFile()
      if (!picked) return
      const summary = await api.imports.importBackup(picked.content)
      await useLibraryStore.getState().refreshAll()
      pushToast(
        `Restored ${summary.history} history items, ${summary.playlists} playlists${summary.tracks ? `, ${summary.tracks} tracks` : ''}${summary.homeShelves ? `, ${summary.homeShelves} home shelves` : ''}`,
        'success'
      )
    } catch (e) {
      pushToast(cleanError(e), 'error')
    }
  }

  const onExportBackup = async (): Promise<void> => {
    try {
      const file = await api.exportBackup()
      if (file) pushToast(`Exported data to ${file}`, 'success')
    } catch (e) {
      pushToast(cleanError(e), 'error')
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={youtubeSyncing || !youtubeAccount?.signedIn}
          title={
            youtubeAccount?.signedIn
              ? 'Sync Liked Songs and playlists from your YouTube Music account'
              : 'Sign in to YouTube Music in Profile & Settings first'
          }
          onClick={() => void syncYouTubeLibrary(false)}
          className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-[12.5px] font-semibold text-black transition-colors hover:opacity-90 disabled:opacity-40"
        >
          <RefreshCw size={14} className={youtubeSyncing ? 'animate-spin' : ''} /> {youtubeSyncing ? 'Syncing YouTube Music…' : 'YouTube Music library'}
        </button>
        <button
          type="button"
          onClick={() => {
            setModalKind('youtube')
            setError(null)
          }}
          className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-white transition-colors hover:bg-white/14"
        >
          <Link2 size={14} /> Import YouTube
        </button>
        <button
          type="button"
          onClick={() => {
            setModalKind('spotify')
            setError(null)
          }}
          className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-white transition-colors hover:bg-white/14"
        >
          <Link2 size={14} /> Import Spotify
        </button>
        <button
          type="button"
          onClick={() => void onImportBackup()}
          className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-white transition-colors hover:bg-white/14"
        >
          <Upload size={14} /> Import backup
        </button>
        <button
          type="button"
          onClick={() => void onExportBackup()}
          className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-white transition-colors hover:bg-white/14"
        >
          <Save size={14} /> Export JSON
        </button>
      </div>

      <Modal
        open={modalKind != null}
        title={modalKind === 'youtube' ? 'Import from YouTube' : 'Import from Spotify'}
        onClose={closeModal}
        footer={
          <>
            <button type="button" onClick={closeModal} disabled={busy} className="rounded-full bg-white/8 px-4 py-2 text-[13px] disabled:opacity-50">
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void runImport()}
              disabled={busy || !input.trim()}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-[13px] font-semibold text-black disabled:opacity-40"
            >
              {busy ? <Spinner size={14} /> : modalKind === 'youtube' ? <Download size={14} /> : <FileJson size={14} />}
              {busy ? 'Importing…' : 'Import'}
            </button>
          </>
        }
      >
        <p className="mb-3 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
          {modalKind === 'youtube'
            ? 'Paste a YouTube or YouTube Music playlist, album or song link. You can paste several links, one per line. Playlists are saved as playlists in your library; a single song opens the “Add to playlist” dialog.'
            : 'Paste a public Spotify playlist, album or track link (or spotify: URI). You can paste several links, one per line. Tracks are matched to YouTube Music. No login or token required.'}
        </p>
        <input
          autoFocus
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) void runImport()
          }}
          placeholder={modalKind === 'youtube' ? 'https://music.youtube.com/playlist?list=…' : 'https://open.spotify.com/playlist/…'}
          className="min-h-[92px] w-full resize-y rounded-xl border border-[var(--border-alt)] bg-black/35 px-3.5 py-2.5 text-[13.5px] outline-none placeholder:text-[var(--text-muted)] focus:border-[var(--accent)]/60"
          disabled={busy}
        />
        {statusText ? <div className="mt-3 text-[12.5px] text-[var(--text-secondary)]">{statusText}</div> : null}
        {error ? <div className="mt-3 rounded-xl border border-[#ff4d4f]/40 bg-[#ff4d4f]/8 px-3.5 py-2.5 text-[12.5px] text-[#ff8a8c]">{error}</div> : null}
      </Modal>

      {addToPlaylistDialog}
    </>
  )
}
