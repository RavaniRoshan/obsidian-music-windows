import { Download, X } from 'lucide-react'
import { useDownloadStore } from '../stores/downloadStore'

export function ActiveDownloads() {
  const active = useDownloadStore((s) => s.active)
  const cancel = useDownloadStore((s) => s.cancel)
  const items = Object.values(active)
  if (items.length === 0) return null
  return (
    <section className="card p-4" data-testid="active-downloads">
      <div className="mb-3 flex items-center gap-2 text-[13.5px] font-semibold">
        <Download size={15} className="text-[var(--accent)]" /> Downloading
        <span className="rounded-full bg-white/8 px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">{items.length}</span>
      </div>
      <ul className="flex flex-col gap-2.5">
        {items.map((d) => (
          <li key={d.videoId} className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium">{d.title}</div>
              <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/8">
                <div className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-200" style={{ width: `${Math.round(d.progress * 100)}%` }} />
              </div>
            </div>
            <span className="w-10 shrink-0 text-right text-[11.5px] tabular-nums text-[var(--text-secondary)]">{Math.round(d.progress * 100)}%</span>
            <button
              type="button"
              title="Cancel download"
              onClick={() => void cancel(d.videoId)}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-white/8 hover:text-white"
            >
              <X size={14} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
