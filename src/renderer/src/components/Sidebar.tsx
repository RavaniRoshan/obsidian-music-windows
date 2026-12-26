import { Compass, History, House, Library, Search, Server, SlidersHorizontal, User, type LucideIcon } from 'lucide-react'
import { useAppStore, type Page } from '../stores/appStore'
import { useLibraryStore } from '../stores/libraryStore'
import { classNames } from '../lib/format'
import logo from '../assets/logo.png'

interface NavItem {
  key: string
  label: string
  icon: LucideIcon
  page: Page
  matches: (page: Page) => boolean
}

const NAV_ITEMS: NavItem[] = [
  { key: 'home', label: 'Home', icon: House, page: { name: 'home' }, matches: (p) => p.name === 'home' },
  { key: 'search', label: 'Search', icon: Search, page: { name: 'search' }, matches: (p) => p.name === 'search' || p.name === 'artist' || p.name === 'album' || p.name === 'remote_playlist' || p.name === 'category' },
  { key: 'discover', label: 'Discover', icon: Compass, page: { name: 'discover' }, matches: (p) => p.name === 'discover' },
  { key: 'library', label: 'Library', icon: Library, page: { name: 'library' }, matches: (p) => p.name === 'library' || p.name === 'playlist' || p.name === 'liked' },
  { key: 'history', label: 'History', icon: History, page: { name: 'history' }, matches: (p) => p.name === 'history' },
  { key: 'equalizer', label: 'Equalizer', icon: SlidersHorizontal, page: { name: 'equalizer' }, matches: (p) => p.name === 'equalizer' },
  { key: 'sources', label: 'Sources', icon: Server, page: { name: 'sources' }, matches: (p) => p.name === 'sources' },
  { key: 'profile', label: 'Profile & Settings', icon: User, page: { name: 'profile' }, matches: (p) => p.name === 'profile' || p.name === 'about' }
]

export function Sidebar() {
  const page = useAppStore((s) => s.page)
  const navigate = useAppStore((s) => s.navigate)
  const localTracks = useLibraryStore((s) => s.localTracks)
  const playlists = useLibraryStore((s) => s.playlists)
  const likedIds = useLibraryStore((s) => s.likedIds)
  const youtubeAccount = useAppStore((s) => s.youtubeAccount)
  const openAccountDialog = useAppStore((s) => s.openAccountDialog)

  const stats: { label: string; value: number; page: Page }[] = [
    { label: 'Local tracks', value: localTracks.length, page: { name: 'library' } },
    { label: 'Liked songs', value: likedIds.size, page: { name: 'liked' } },
    { label: 'Playlists', value: playlists.playlists.length, page: { name: 'library' } }
  ]

  return (
    <aside className="flex w-[228px] shrink-0 flex-col border-r border-[var(--border)] bg-[var(--bg-surface-1)]/60">
      <div className="flex items-center gap-3 px-4 pb-3 pt-5">
        <img src={logo} alt="Obsidian Music" className="h-10 w-10 rounded-xl shadow-lg" draggable={false} />
        <div className="leading-tight">
          <div className="text-[17px] font-bold" style={{ fontFamily: 'var(--font-display)' }}>
            Obsidian
          </div>
          <div className="text-[11px] uppercase tracking-[0.2em] text-[var(--text-muted)]">Music</div>
        </div>
      </div>

      <nav className="mt-2 flex flex-1 flex-col gap-0.5 px-2.5">
        {NAV_ITEMS.map((item) => {
          const active = item.matches(page)
          const Icon = item.icon
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => navigate(item.page)}
              className={classNames(
                'flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[13.5px] font-medium transition-all',
                active
                  ? 'bg-gradient-to-r from-[var(--accent)]/25 to-transparent text-[var(--text-primary)] shadow-inner ring-1 ring-[var(--accent)]/30'
                  : 'text-[var(--text-secondary)] hover:bg-white/5 hover:text-[var(--text-primary)]'
              )}
            >
              <Icon size={18} className={active ? 'text-[var(--accent-light)]' : ''} />
              <span>{item.label}</span>
              {active ? <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[var(--accent)]" /> : null}
            </button>
          )
        })}
      </nav>

      {youtubeAccount?.signedIn ? (
        <button type="button" onClick={() => openAccountDialog()} className="mx-3 mb-2 flex items-center gap-2.5 rounded-2xl border border-[var(--border)] bg-black/25 px-3 py-2.5 text-left transition-colors hover:bg-white/5">
          {youtubeAccount.avatarUrl ? (
            <img src={youtubeAccount.avatarUrl} referrerPolicy="no-referrer" alt="" className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-white/10" />
          ) : (
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/8 text-[11px] font-semibold text-[var(--accent)]">
              {(youtubeAccount.name || 'Y').slice(0, 1).toUpperCase()}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <div className="truncate text-[12px] font-semibold">{youtubeAccount.name}</div>
            <div className="truncate text-[10.5px] text-[var(--text-muted)]">YouTube Music</div>
          </div>
        </button>
      ) : (
        <button type="button" onClick={() => openAccountDialog()} className="mx-3 mb-2 flex items-center gap-2.5 rounded-2xl border border-[var(--border)] bg-black/25 px-3 py-2.5 text-left transition-colors hover:bg-white/5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/8 text-[var(--text-muted)]">
            <User size={15} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[12px] font-semibold">Not signed in</span>
            <span className="block truncate text-[10.5px] text-[var(--text-muted)]">Sign in to YouTube Music</span>
          </span>
        </button>
      )}

      <div className="m-3 rounded-2xl border border-[var(--border)] bg-black/25 p-3">
        <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">Your library</div>
        <div className="flex flex-col gap-1.5">
          {stats.map((s) => (
            <button
              key={s.label}
              type="button"
              onClick={() => navigate(s.page)}
              className="flex items-center justify-between rounded-lg px-1.5 py-1 text-left text-[12.5px] text-[var(--text-secondary)] transition-colors hover:bg-white/5 hover:text-white"
            >
              <span>{s.label}</span>
              <span className="font-semibold text-[var(--text-primary)]">{s.value}</span>
            </button>
          ))}
        </div>
      </div>
    </aside>
  )
}
