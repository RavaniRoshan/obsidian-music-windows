import { ChevronDown, ChevronUp, ListMusic, Trash2, X } from 'lucide-react'
import { usePlayerStore } from '../stores/playerStore'
import { Artwork } from './Artwork'
import { IconButton, EmptyState, PlayPauseBars } from './ui'
import { classNames, formatSeconds } from '../lib/format'

export function QueuePanel() {
  const open = usePlayerStore((s) => s.queueOpen)
  const fullPlayerOpen = usePlayerStore((s) => s.fullPlayerOpen)
  const queue = usePlayerStore((s) => s.queue)
  const index = usePlayerStore((s) => s.index)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const toggleQueue = usePlayerStore((s) => s.toggleQueue)
  const jumpTo = usePlayerStore((s) => s.jumpTo)
  const removeFromQueue = usePlayerStore((s) => s.removeFromQueue)
  const moveQueueItem = usePlayerStore((s) => s.moveQueueItem)

  if (!open) return null

  return (
    <aside
      className={classNames(
        'fixed right-0 top-[38px] z-50 flex w-[380px] flex-col border-l border-[var(--border)] bg-[var(--bg-surface-1)]/95 shadow-2xl backdrop-blur-2xl animate-fade-in',
        fullPlayerOpen ? 'bottom-0' : 'bottom-[86px]'
      )}
    >
      <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
        <div className="flex items-center gap-2 text-[14px] font-semibold" style={{ fontFamily: 'var(--font-display)' }}>
          <ListMusic size={17} className="text-[var(--accent)]" />
          Queue
          <span className="rounded-full bg-white/8 px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">{queue.length}</span>
        </div>
        <IconButton title="Close queue" onClick={() => toggleQueue(false)} size="sm">
          <X size={16} />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {queue.length === 0 ? (
          <EmptyState icon={<ListMusic size={30} />} title="Queue is empty" subtitle="Play a song or add tracks to the queue." />
        ) : (
          <ul className="flex flex-col gap-0.5">
            {queue.map((track, i) => {
              const active = i === index
              return (
                <li
                  key={`${track.videoId}-${i}`}
                  className={classNames(
                    'group flex items-center gap-2.5 rounded-xl px-2 py-1.5 transition-colors',
                    active ? 'bg-[var(--accent)]/15 ring-1 ring-[var(--accent)]/25' : 'hover:bg-white/5'
                  )}
                >
                  <button
                    type="button"
                    onClick={() => void jumpTo(i)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    title="Play this track"
                  >
                    <div className="relative h-10 w-10 shrink-0">
                      <Artwork track={track} className="h-10 w-10 rounded-lg" iconSize={16} />
                      {active ? (
                        <span className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/60">
                          <PlayPauseBars playing={isPlaying} />
                        </span>
                      ) : null}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className={classNames('truncate text-[13px] font-medium', active ? 'text-[var(--accent-light)]' : 'text-[var(--text-primary)]')}>
                        {track.title}
                      </div>
                      <div className="truncate text-[11.5px] text-[var(--text-muted)]">{track.artist}</div>
                    </div>
                    {track.durationSec ? <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-muted)]">{formatSeconds(track.durationSec)}</span> : null}
                  </button>
                  <div className="flex shrink-0 items-center opacity-0 transition-opacity group-hover:opacity-100">
                    <IconButton
                      title="Move up"
                      size="sm"
                      disabled={i === 0}
                      onClick={() => moveQueueItem(i, i - 1)}
                    >
                      <ChevronUp size={14} />
                    </IconButton>
                    <IconButton
                      title="Move down"
                      size="sm"
                      disabled={i === queue.length - 1}
                      onClick={() => moveQueueItem(i, i + 1)}
                    >
                      <ChevronDown size={14} />
                    </IconButton>
                    <IconButton title="Remove from queue" size="sm" onClick={() => removeFromQueue(i)}>
                      <Trash2 size={14} />
                    </IconButton>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </aside>
  )
}
