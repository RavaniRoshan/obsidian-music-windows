import { useEffect, useState } from 'react'
import { Minimize2, Minus, Square, X } from 'lucide-react'
import { api } from '../api/obsidian'
import { usePlayerStore } from '../stores/playerStore'
import logo from '../assets/logo.png'

export function TitleBar() {
  const [maximized, setMaximized] = useState(false)
  const currentTrack = usePlayerStore((s) => s.currentTrack)

  useEffect(() => {
    api.window.isMaximized().then(setMaximized).catch(() => undefined)
  }, [])

  const onMaximize = (): void => {
    api.window.toggleMaximize().then(setMaximized).catch(() => undefined)
  }

  return (
    <header className="drag-region flex h-[38px] shrink-0 items-center justify-between pl-3 pr-1 select-none border-b border-[var(--border)] bg-black/40">
      <div className="flex items-center gap-2.5">
        <img src={logo} alt="" className="h-[18px] w-[18px] rounded-[4px]" draggable={false} />
        <span className="text-[13px] font-semibold tracking-wide" style={{ fontFamily: 'var(--font-display)' }}>
          Obsidian Music
        </span>
        <span className="rounded-full bg-white/6 px-2 py-[2px] text-[10px] uppercase tracking-widest text-[var(--text-muted)]">for Windows</span>
        {currentTrack ? (
          <span className="ml-2 max-w-[420px] truncate text-[12px] text-[var(--text-secondary)]">
            · {currentTrack.title}
            {currentTrack.artist ? ` — ${currentTrack.artist}` : ''}
          </span>
        ) : null}
      </div>
      <div className="no-drag flex items-center">
        <button
          type="button"
          aria-label="Minimize"
          title="Minimize"
          onClick={() => void api.window.minimize()}
          className="flex h-[38px] w-[46px] items-center justify-center text-[var(--text-secondary)] transition-colors hover:bg-white/8 hover:text-white"
        >
          <Minus size={15} />
        </button>
        <button
          type="button"
          aria-label="Maximize"
          title={maximized ? 'Restore' : 'Maximize'}
          onClick={onMaximize}
          className="flex h-[38px] w-[46px] items-center justify-center text-[var(--text-secondary)] transition-colors hover:bg-white/8 hover:text-white"
        >
          {maximized ? <Minimize2 size={13} /> : <Square size={12} />}
        </button>
        <button
          type="button"
          aria-label="Close"
          title="Close"
          onClick={() => void api.window.close()}
          className="flex h-[38px] w-[46px] items-center justify-center text-[var(--text-secondary)] transition-colors hover:bg-[#e81123] hover:text-white"
        >
          <X size={16} />
        </button>
      </div>
    </header>
  )
}
