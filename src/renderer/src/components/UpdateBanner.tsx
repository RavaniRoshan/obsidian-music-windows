import { Download, Sparkles } from 'lucide-react'
import { useAppStore } from '../stores/appStore'

/** Slim banner shown above the now-playing bar while an app update is downloading / ready. */
export function UpdateBanner() {
  const status = useAppStore((s) => s.updateStatus)
  const installUpdate = useAppStore((s) => s.installUpdate)
  if (!status) return null

  if (status.state === 'available' || status.state === 'downloading') {
    return (
      <div
        className="flex shrink-0 items-center justify-center gap-3 border-t border-[var(--border)] bg-[var(--accent)]/12 px-4 py-2 text-[12.5px] text-[var(--accent-light)]"
        data-testid="update-banner"
      >
        <Download size={14} />
        <span>
          Update {status.version ? `v${status.version} ` : ''}available
          {status.state === 'downloading' ? ` — downloading ${status.percent ?? 0}%` : ' — download starting…'}
        </span>
      </div>
    )
  }
  if (status.state === 'downloaded') {
    return (
      <div
        className="flex shrink-0 items-center justify-center gap-3 border-t border-[var(--border)] bg-[var(--accent)]/16 px-4 py-2 text-[12.5px] text-[var(--accent-light)]"
        data-testid="update-banner"
      >
        <Sparkles size={14} />
        <span>Update {status.version ? `v${status.version} ` : ''}is downloaded and ready.</span>
        <button
          type="button"
          onClick={() => void installUpdate()}
          className="rounded-full bg-[var(--accent)] px-3.5 py-1 text-[12px] font-semibold text-black hover:opacity-90"
        >
          Restart &amp; install
        </button>
      </div>
    )
  }
  return null
}
