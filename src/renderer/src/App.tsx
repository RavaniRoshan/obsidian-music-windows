import { useEffect, useState } from 'react'
import { api } from './api/obsidian'
import { TitleBar } from './components/TitleBar'
import { Sidebar } from './components/Sidebar'
import { Toasts } from './components/Toasts'
import { NowPlayingBar } from './components/NowPlayingBar'
import { FullPlayer } from './components/FullPlayer'
import { QueuePanel } from './components/QueuePanel'
import { UpdateBanner } from './components/UpdateBanner'
import { AccountDialog } from './components/AccountDialog'
import { HomePage } from './pages/HomePage'
import { LibraryPage } from './pages/LibraryPage'
import { PlaylistPage } from './pages/PlaylistPage'
import { LikedSongsPage } from './pages/LikedSongsPage'
import { HistoryPage } from './pages/HistoryPage'
import { ProfilePage } from './pages/ProfilePage'
import { SearchPage } from './pages/SearchPage'
import { DiscoverPage } from './pages/DiscoverPage'
import { ArtistPage } from './pages/ArtistPage'
import { AlbumPage } from './pages/AlbumPage'
import { RemotePlaylistPage } from './pages/RemotePlaylistPage'
import { EqualizerPage } from './pages/EqualizerPage'
import { SourcesPage } from './pages/SourcesPage'
import { useAppStore, type Page } from './stores/appStore'
import { useLibraryStore } from './stores/libraryStore'
import { getEngine, usePlayerStore } from './stores/playerStore'
import { installDsp } from './audio/dspSetup'
import { installMediaBridge } from './mediaBridge'
import { installOpenRequests } from './openRequests'
import { Spinner, TooltipProvider } from './components/ui'
import { motion } from 'motion/react'

let bootstrapped = false

function renderPage(page: Page) {
  switch (page.name) {
    case 'home':
      return <HomePage />
    case 'search':
      return <SearchPage />
    case 'discover':
      return <DiscoverPage />
    case 'library':
      return <LibraryPage />
    case 'history':
      return <HistoryPage />
    case 'profile':
      return <ProfilePage />
    case 'playlist':
      return <PlaylistPage key={page.playlistId} playlistId={page.playlistId} />
    case 'liked':
      return <LikedSongsPage />
    case 'sources':
      return <SourcesPage />
    case 'equalizer':
      return <EqualizerPage />
    case 'artist':
      return <ArtistPage key={page.browseId} browseId={page.browseId} />
    case 'album':
      return <AlbumPage key={page.browseId} browseId={page.browseId} />
    case 'remote_playlist':
      return <RemotePlaylistPage key={page.browseId} browseId={page.browseId} />
    default:
      return <HomePage />
  }
}

export function App() {
  const page = useAppStore((s) => s.page)
  const initialized = useAppStore((s) => s.initialized)
  const pushToast = useAppStore((s) => s.pushToast)
  const playerError = usePlayerStore((s) => s.error)
  const clearError = usePlayerStore((s) => s.clearError)
  const [bootError, setBootError] = useState<string | null>(null)

  useEffect(() => {
    if (bootstrapped) return
    bootstrapped = true
    const boot = async (): Promise<void> => {
      try {
        await useAppStore.getState().init()
        installDsp()
        await useLibraryStore.getState().refreshAll()
        await usePlayerStore.getState().restore()
        installMediaBridge()
        installOpenRequests()
        void getEngine()
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        setBootError(message)
        pushToast(`Startup failed: ${message}`, 'error')
      }
    }
    void boot()
  }, [pushToast])

  useEffect(() => {
    if (!playerError) return
    pushToast(playerError, 'error')
    clearError()
  }, [playerError, pushToast, clearError])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null
      const tag = target?.tagName?.toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) return
      const player = usePlayerStore.getState()
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        const appState = useAppStore.getState()
        void appState.setSetting('sidebar_collapsed', appState.settings?.sidebar_collapsed !== true).catch(() => undefined)
        return
      }
      if (e.code === 'Space') {
        e.preventDefault()
        void player.togglePlay()
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        player.seek(player.positionMs + (e.shiftKey ? 30_000 : 5_000))
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        player.seek(player.positionMs - (e.shiftKey ? 30_000 : 5_000))
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        player.setVolume(player.volume + 0.05)
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        player.setVolume(player.volume - 0.05)
      } else if (e.key.toLowerCase() === 'n') {
        void player.next()
      } else if (e.key.toLowerCase() === 'p') {
        void player.previous()
      } else if (e.key.toLowerCase() === 'l') {
        const t = player.currentTrack
        if (t) void useLibraryStore.getState().toggleLike(t).catch(() => undefined)
      } else if (e.key.toLowerCase() === 'f') {
        player.toggleFullPlayer()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    const onDragOver = (e: DragEvent): void => {
      e.preventDefault()
    }
    const onDrop = (e: DragEvent): void => {
      e.preventDefault()
      const files = Array.from(e.dataTransfer?.files ?? [])
      if (files.length === 0) return
      const paths = files.map((f) => window.obsidian.getPathForFile(f)).filter((p) => p && p.length > 0)
      if (paths.length === 0) return
      pushToast(`Importing ${paths.length} dropped item(s)…`)
      void (async () => {
        try {
          const result = await api.library.importDropped(paths)
          await useLibraryStore.getState().refreshAll()
          pushToast(`Imported: ${result.scan.added} new track(s) from ${paths.length} item(s)`, 'success')
        } catch (error) {
          pushToast(error instanceof Error ? error.message : String(error), 'error')
        }
      })()
    }
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('drop', onDrop)
    }
  }, [pushToast])

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: light)')
    const handler = (): void => useAppStore.getState().applyTheme()
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [])

  const pageKey = JSON.stringify(page)

  return (
    <TooltipProvider>
      <div className="flex h-full flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
        <TitleBar />
        {!initialized ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-[var(--text-secondary)]">
            {bootError ? (
              <>
                <div className="text-[15px] font-semibold text-[#ff6b6d]">Could not start Obsidian Music</div>
                <div className="max-w-lg text-center text-[12.5px] text-[var(--text-muted)]">{bootError}</div>
              </>
            ) : (
              <>
                <Spinner size={26} className="text-[var(--accent)]" />
                <div className="text-[13px]">Loading Obsidian Music…</div>
              </>
            )}
          </div>
        ) : (
          <>
            <div className="flex min-h-0 flex-1">
              <Sidebar />
              <main className="relative min-w-0 flex-1 overflow-y-auto">
                <motion.div
                  key={pageKey}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18, ease: 'easeOut' }}
                >
                  {renderPage(page)}
                </motion.div>
              </main>
            </div>
            <UpdateBanner />
            <NowPlayingBar />
          </>
        )}
        <FullPlayer />
        <QueuePanel />
        <AccountDialog />
        <Toasts />
      </div>
    </TooltipProvider>
  )
}
