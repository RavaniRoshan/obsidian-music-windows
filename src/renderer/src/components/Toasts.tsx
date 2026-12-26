import { CircleAlert, CircleCheck, Info, X } from 'lucide-react'
import { useAppStore } from '../stores/appStore'
import { classNames } from '../lib/format'

export function Toasts() {
  const toasts = useAppStore((s) => s.toasts)
  const dismiss = useAppStore((s) => s.dismissToast)
  if (toasts.length === 0) return null
  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      role="status"
      data-testid="toasts"
      className="pointer-events-none fixed right-4 top-[50px] z-[200] flex w-[360px] flex-col gap-2"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className={classNames(
            'pointer-events-auto glass flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-[13px] shadow-xl animate-slide-up',
            t.kind === 'error' ? 'border-[#ff4d4f]/40' : t.kind === 'success' ? 'border-[#2ecc71]/40' : 'border-white/10'
          )}
        >
          <span className="mt-[2px] shrink-0">
            {t.kind === 'error' ? (
              <CircleAlert size={15} className="text-[#ff6b6d]" />
            ) : t.kind === 'success' ? (
              <CircleCheck size={15} className="text-[#2ecc71]" />
            ) : (
              <Info size={15} className="text-[var(--accent)]" />
            )}
          </span>
          <span className="flex-1 break-words leading-snug text-[var(--text-primary)]">{t.message}</span>
          <button type="button" onClick={() => dismiss(t.id)} className="shrink-0 text-[var(--text-muted)] hover:text-white" aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  )
}
