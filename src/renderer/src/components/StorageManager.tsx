import { useCallback, useEffect, useState } from 'react'
import { Database, FolderOpen, RotateCcw, Trash2 } from 'lucide-react'
import type { StorageInfo } from '@shared/data'
import { api } from '../api/obsidian'
import { useAppStore } from '../stores/appStore'
import { formatBytes } from '../lib/format'
import { Modal } from './ui'

function StorageRow({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-[var(--border)] px-4 py-3 last:border-b-0">
      <div className="min-w-0">
        <div className="text-[13.5px] font-medium">{label}</div>
        {hint ? <div className="mt-0.5 truncate text-[11.5px] text-[var(--text-secondary)]" title={hint}>{hint}</div> : null}
      </div>
      <div className="shrink-0 text-[12.5px] tabular-nums text-[var(--text-secondary)]">{value}</div>
    </div>
  )
}

export function StorageManager() {
  const pushToast = useAppStore((s) => s.pushToast)
  const [info, setInfo] = useState<StorageInfo | null>(null)
  const [clearing, setClearing] = useState(false)
  const [removeOpen, setRemoveOpen] = useState(false)
  const [includeDownloads, setIncludeDownloads] = useState(false)
  const [confirmChecked, setConfirmChecked] = useState(false)
  const [removing, setRemoving] = useState(false)

  const refresh = useCallback(async (): Promise<void> => {
    try {
      setInfo(await api.storage.info())
    } catch {
      // ignore
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const onOpenFolder = async (): Promise<void> => {
    try {
      const ok = await api.storage.openDataFolder()
      if (!ok) pushToast('Could not open the data folder', 'error')
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  const onClearCache = async (): Promise<void> => {
    if (clearing) return
    setClearing(true)
    try {
      const res = await api.storage.clearCache()
      await refresh()
      pushToast(`Cache cleared (freed ~${formatBytes(res.freedBytes)})`, 'success')
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    } finally {
      setClearing(false)
    }
  }

  const onRemoveAll = async (): Promise<void> => {
    if (!confirmChecked || removing) return
    setRemoving(true)
    try {
      await api.storage.removeAllData(includeDownloads, true)
      // The app relaunches itself after removal
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
      setRemoving(false)
    }
  }

  return (
    <>
      <section className="card overflow-hidden" data-testid="storage-manager">
        <div className="flex items-center gap-2 border-b border-[var(--border)] bg-white/[0.02] px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
          <Database size={13} /> Data &amp; storage
        </div>
        {info ? (
          <>
            <StorageRow label="App data folder" value={`${formatBytes(info.totalUserDataBytes)} total`} hint={info.userDataPath} />
            <StorageRow label="Library database" value={formatBytes(info.databaseBytes)} hint={`${info.counts.playlists} playlists · ${info.counts.playlistTracks} playlist entries · ${info.counts.downloads} downloads · ${info.counts.history} history entries · ${info.counts.localTracks} local tracks · ${info.counts.lyricsCache} cached lyrics`} />
            <StorageRow label="Artwork cache" value={formatBytes(info.artworkBytes)} hint="Extracted embedded cover art for local files" />
            <StorageRow label="Playlist covers" value={formatBytes(info.coversBytes)} hint="Custom playlist cover images you picked" />
            <StorageRow label="Cache (temp + Chromium)" value={formatBytes(info.cacheBytes)} hint="Temporary files and Chromium HTTP cache" />
            <StorageRow label="Logs" value={formatBytes(info.logsBytes)} hint="logs\\obsidian.log" />
            <StorageRow label="Downloads" value={formatBytes(info.downloadsBytes)} hint={info.downloadsPath} />
          </>
        ) : (
          <div className="px-4 py-3 text-[12.5px] text-[var(--text-muted)]">Reading storage information…</div>
        )}
        <div className="flex flex-wrap items-center gap-2 px-4 py-3">
          <button
            type="button"
            onClick={() => void onOpenFolder()}
            className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-white/14"
          >
            <FolderOpen size={14} /> Open data folder
          </button>
          <button
            type="button"
            disabled={clearing}
            onClick={() => void onClearCache()}
            className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-white/14 disabled:opacity-40"
          >
            <RotateCcw size={14} className={clearing ? 'animate-spin' : ''} /> {clearing ? 'Clearing…' : 'Clear cache'}
          </button>
          <button
            type="button"
            onClick={() => {
              setIncludeDownloads(false)
              setConfirmChecked(false)
              setRemoveOpen(true)
            }}
            className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-[#ff6b6d] hover:bg-[#ff4d4f]/15"
          >
            <Trash2 size={14} /> Remove all app data
          </button>
        </div>
      </section>

      <Modal
        open={removeOpen}
        title="Remove all app data?"
        onClose={() => {
          if (!removing) setRemoveOpen(false)
        }}
        footer={
          <>
            <button type="button" onClick={() => setRemoveOpen(false)} disabled={removing} className="rounded-full bg-white/8 px-4 py-2 text-[13px] disabled:opacity-50">
              Cancel
            </button>
            <button
              type="button"
              disabled={!confirmChecked || removing}
              onClick={() => void onRemoveAll()}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#ff4d4f] px-4 py-2 text-[13px] font-semibold text-white disabled:opacity-40"
            >
              <Trash2 size={14} /> {removing ? 'Removing…' : 'Remove everything'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-3 text-[13px] leading-relaxed text-[var(--text-secondary)]">
          <p>
            This removes <span className="font-semibold text-[var(--text-primary)]">all data the app saved</span>
            : settings, the library database (playlists, liked songs, history, downloads list, local library index), sign-in sessions
            (YouTube, Spotify), artwork and covers caches, temporary files, logs and the renderer storage (queue checkpoint).
            The app will restart with a fresh first-run setup.
          </p>
          <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[var(--border-alt)] bg-black/30 px-3.5 py-2.5">
            <input
              type="checkbox"
              checked={includeDownloads}
              onChange={(e) => setIncludeDownloads(e.target.checked)}
              className="h-4 w-4 accent-[#ff4d4f]"
              aria-label="Also delete downloaded music"
            />
            <span>
              Also delete downloaded music{info ? ` (${formatBytes(info.downloadsBytes)} in ${info.downloadsPath})` : ''}
            </span>
          </label>
          <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[#ff4d4f]/40 bg-[#ff4d4f]/8 px-3.5 py-2.5">
            <input
              type="checkbox"
              checked={confirmChecked}
              onChange={(e) => setConfirmChecked(e.target.checked)}
              className="h-4 w-4 accent-[#ff4d4f]"
              aria-label="I understand this cannot be undone"
            />
            <span className="text-[#ff8a8c]">I understand this cannot be undone.</span>
          </label>
        </div>
      </Modal>
    </>
  )
}
