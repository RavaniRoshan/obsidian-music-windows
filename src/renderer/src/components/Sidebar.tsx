import { Compass, History, House, Library, PanelLeftClose, PanelLeftOpen, Search, Server, SlidersHorizontal, User, type LucideIcon } from 'lucide-react'
import { useAppStore, type Page } from '../stores/appStore'
import { useLibraryStore } from '../stores/libraryStore'
import { classNames } from '../lib/format'
import { Tooltip } from './ui'
import logo from '../assets/logo.png'

interface NavItem {
  key: string
  label: string
  icon: LucideIcon
  page: Page
  matches: (page: Page) => boolean
}

export const SIDEBAR_WIDTH_EXPANDED = 228
export const SIDEBAR_WIDTH_COLLAPSED = 68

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
  const settings = useAppStore((s) => s.settings)
  const setSetting = useAppStore((s) => s.setSetting)
  const pushToast = useAppStore((s) => s.pushToast)
  const localTracks = useLibraryStore((s) => s.localTracks)
  const playlists = useLibraryStore((s) => s.playlists)
  const likedIds = useLibraryStore((s) => s.likedIds)
  const youtubeAccount = useAppStore((s) => s.youtubeAccount)
  const openAccountDialog = useAppStore((s) => s.openAccountDialog)

  const collapsed = settings?.sidebar_collapsed === true

  const toggleCollapsed = (): void => {
    void setSetting('sidebar_collapsed', !collapsed).catch((e) => pushToast(e instanceof Error ? e.message : String(e), 'error'))
  }

  const stats: { label: string; value: number; page: Page }[] = [
    { label: 'Local tracks', value: localTracks.length, page: { name: 'library' } },
    { label: 'Liked songs', value: likedIds.size, page: { name: 'liked' } },
    { label: 'Playlists', value: playlists.playlists.length, page: { name: 'library' } }
  ]

  const accountButton = (() => {
    const isSignedIn = youtubeAccount?.signedIn === true
    const avatar = isSignedIn ? (
      youtubeAccount?.avatarUrl ? (
        <img src={youtubeAccount.avatarUrl} referrerPolicy="no-referrer" alt="" className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-white/10" />
      ) : (
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/8 text-[11px] font-semibold text-[var(--accent)]">
          {(youtubeAccount?.name || 'Y').slice(0, 1).toUpperCase()}
        </span>
      )
    ) : (
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/8 text-[var(--text-muted)]">
        <User size={15} />
      </span>
    )
    const content = (
      <>
        {avatar}
        {!collapsed ? (
          isSignedIn ? (
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12px] font-semibold">{youtubeAccount?.name}</span>
              <span className="block truncate text-[10.5px] text-[var(--text-muted)]">YouTube Music</span>
            </span>
          ) : (
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12px] font-semibold">Not signed in</span>
              <span className="block truncate text-[10.5px] text-[var(--text-muted)]">Sign in to YouTube Music</span>
            </span>
          )
        ) : null}
      </>
    )
    const button = (
      <button
        type="button"
        aria-label={isSignedIn ? `YouTube Music account: ${youtubeAccount?.name ?? ''}` : 'Not signed in'}
        onClick={() => openAccountDialog()}
        className={classNames(
          'flex items-center gap-2.5 rounded-2xl border border-[var(--border)] bg-black/25 py-2.5 text-left transition-colors hover:bg-white/5',
          collapsed ? 'mx-auto mb-2 h-11 w-11 justify-center px-0' : 'mx-3 mb-2 px-3'
        )}
      >
        {content}
      </button>
    )
    return collapsed ? (
      <Tooltip content={isSignedIn ? `${youtubeAccount?.name} · YouTube Music` : 'Sign in to YouTube Music'} side="right">
        {button}
      </Tooltip>
    ) : (
      button
    )
  })()

  return (
    <aside
      data-testid="sidebar"
      data-collapsed={collapsed ? 'true' : 'false'}
      className={classNames(
        'flex shrink-0 flex-col overflow-hidden border-r border-[var(--border)] bg-[var(--bg-surface-1)]/60 transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
        collapsed ? 'w-[68px]' : 'w-[228px]'
      )}
    >
      <div className={classNames('flex items-center gap-3 pb-3 pt-5', collapsed ? 'flex-col gap-2 px-2' : 'px-4')}>
        <img
          src={logo}
          alt="Obsidian Music"
          className="h-10 w-10 shrink-0 rounded-xl shadow-lg"
          draggable={false}
        />
        {!collapsed ? (
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate text-[17px] font-bold" style={{ fontFamily: 'var(--font-display)' }}>
              Obsidian
            </div>
            <div className="truncate text-[11px] uppercase tracking-[0.2em] text-[var(--text-muted)]">Music</div>
          </div>
        ) : null}
        <Tooltip content={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} side={collapsed ? 'right' : 'bottom'}>
          <button
            type="button"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            onClick={toggleCollapsed}
            className={classNames(
              'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-white/10 hover:text-white',
              collapsed && 'h-7 w-7'
            )}
          >
            {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={16} />}
          </button>
        </Tooltip>
      </div>

      <nav className={classNames('mt-2 flex flex-1 flex-col gap-0.5 overflow-y-auto', collapsed ? 'items-center px-2' : 'px-2.5')} aria-label="Main navigation">
        {NAV_ITEMS.map((item) => {
          const active = item.matches(page)
          const Icon = item.icon
          const button = (
            <button
              key={item.key}
              type="button"
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
              title={undefined}
              onClick={() => navigate(item.page)}
              className={classNames(
                'relative flex w-full items-center rounded-xl text-left text-[13.5px] font-medium transition-colors duration-150',
                collapsed ? 'h-11 justify-center px-0' : 'gap-3 px-3 py-2.5',
                active
                  ? 'bg-gradient-to-r from-[var(--accent)]/25 to-transparent text-[var(--text-primary)] shadow-inner ring-1 ring-[var(--accent)]/30'
                  : 'text-[var(--text-secondary)] hover:bg-white/5 hover:text-[var(--text-primary)]'
              )}
            >
              {active && collapsed ? (
                <span aria-hidden className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-[var(--accent)]" />
              ) : null}
              <Icon size={18} className={active ? 'text-[var(--accent-light)]' : ''} />
              {!collapsed ? <span className="truncate">{item.label}</span> : null}
              {!collapsed && active ? <span className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" /> : null}
            </button>
          )
          return collapsed ? (
            <Tooltip key={item.key} content={item.label} side="right">
              {button}
            </Tooltip>
          ) : (
            <div key={item.key} className="contents">
              {button}
            </div>
          )
        })}
      </nav>

      {accountButton}

      {!collapsed ? (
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
      ) : (
        <div className="h-3" />
      )}
    </aside>
  )
}
