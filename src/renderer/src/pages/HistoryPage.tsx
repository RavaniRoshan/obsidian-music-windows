import { useEffect, useState } from 'react'
import { Clock, ListMusic, Play, Trash2 } from 'lucide-react'
import type { HistoryRecord, Track } from '@shared/types'
import { api } from '../api/obsidian'
import { useAppStore } from '../stores/appStore'
import { useLibraryStore } from '../stores/libraryStore'
import { usePlayerStore } from '../stores/playerStore'
import { Artwork } from '../components/Artwork'
import { EmptyState, Modal } from '../components/ui'
import { formatRelativeTime } from '../lib/format'

function historyToTrack(h: HistoryRecord): Track {
  return { videoId: h.videoId, title: h.title, artist: h.uploader, thumbnailUrl: h.thumbnailUrl, type: 'song' }
}

export function HistoryPage() {
  const history = useLibraryStore((s) => s.history)
  const refreshHistory = useLibraryStore((s) => s.refreshHistory)
  const pushToast = useAppStore((s) => s.pushToast)
  const setQueue = usePlayerStore((s) => s.setQueue)
  const addToQueue = usePlayerStore((s) => s.addToQueue)
  const currentTrack = usePlayerStore((s) => s.currentTrack)
  const [confirmClear, setConfirmClear] = useState(false)

  useEffect(() => {
    void refreshHistory()
  }, [refreshHistory])

  const playFrom = async (index: number): Promise<void> => {
    try {
      await setQueue(history.map(historyToTrack), index, { sourceType: 'PLAYLIST', sourceId: 'history' })
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  const clearAll = async (): Promise<void> => {
    try {
      await api.history.clear()
      await refreshHistory()
      setConfirmClear(false)
      pushToast('History cleared')
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-6 px-8 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold" style={{ fontFamily: 'var(--font-display)' }}>
            History
          </h1>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)]">{history.length} recently played tracks</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={history.length === 0}
            onClick={() => void playFrom(0)}
            className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-[12.5px] font-semibold text-black disabled:opacity-40"
          >
            <Play size={14} className="fill-current" /> Play all
          </button>
          <button
            type="button"
            disabled={history.length === 0}
            onClick={() => setConfirmClear(true)}
            className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-[#ff6b6d] hover:bg-[#ff4d4f]/15 disabled:opacity-40"
          >
            <Trash2 size={14} /> Clear history
          </button>
        </div>
      </div>

      {history.length === 0 ? (
        <EmptyState icon={<Clock size={30} />} title="No listening history yet" subtitle="Tracks are added after you listen to them for 20 seconds." />
      ) : (
        <ul className="flex flex-col gap-0.5">
          {history.map((h, i) => (
            <li
              key={h.videoId}
              className="group flex items-center gap-3 rounded-xl px-2.5 py-1.5 transition-colors hover:bg-white/5"
            >
              <button type="button" onClick={() => void playFrom(i)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                <span className="flex w-6 shrink-0 items-center justify-center text-[11.5px] tabular-nums text-[var(--text-muted)]">{i + 1}</span>
                <Artwork track={{ thumbnailUrl: h.thumbnailUrl }} className="h-11 w-11 shrink-0 rounded-lg" iconSize={18} />
                <div className="min-w-0 flex-1">
                  <div className={currentTrack?.videoId === h.videoId ? 'truncate text-[13.5px] font-medium text-[var(--accent-light)]' : 'truncate text-[13.5px] font-medium'}>
                    {h.title}
                  </div>
                  <div className="truncate text-[12px] text-[var(--text-secondary)]">{h.uploader}</div>
                </div>
                <span className="shrink-0 text-[11px] text-[var(--text-muted)]">{formatRelativeTime(h.timestampMs)}</span>
                <span className="shrink-0 rounded-full bg-white/6 px-2 py-0.5 text-[10.5px] text-[var(--text-secondary)]">{h.playCount}×</span>
              </button>
              <div className="flex shrink-0 items-center opacity-0 transition-opacity group-hover:opacity-100">
                <button
                  type="button"
                  title="Add to queue"
                  onClick={() => addToQueue(historyToTrack(h))}
                  className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-white/8 hover:text-white"
                >
                  <ListMusic size={15} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Modal
        open={confirmClear}
        title="Clear history?"
        onClose={() => setConfirmClear(false)}
        footer={
          <>
            <button type="button" onClick={() => setConfirmClear(false)} className="rounded-full bg-white/8 px-4 py-2 text-[13px]">
              Cancel
            </button>
            <button type="button" onClick={() => void clearAll()} className="rounded-full bg-[#ff4d4f] px-4 py-2 text-[13px] font-semibold text-white">
              Clear
            </button>
          </>
        }
      >
        <p className="text-[13.5px] text-[var(--text-secondary)]">This removes every record from your listening history. It does not delete any downloaded files.</p>
      </Modal>
    </div>
  )
}
