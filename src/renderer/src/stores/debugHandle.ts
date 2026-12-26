import { getCurrentDspConfig, getDspGraph, getDspRms } from '../audio/DspChain'
import { buildStoryCardDataUrl } from '../lib/storyCard'
import { useAppStore } from './appStore'
import { useDownloadStore } from './downloadStore'
import { useLibraryStore } from './libraryStore'
import { useLyricsStore } from './lyricsStore'
import { getEngine, usePlayerStore } from './playerStore'

/**
 * Debug handle for automated tests (Playwright) and devtools inspection.
 * Exposes the Zustand stores and audio/DSP internals on window.__obsidianStores / __obsidianAudio.
 */
export function installDebugStores(): void {
  ;(window as unknown as { __obsidianStores?: unknown }).__obsidianStores = {
    app: useAppStore,
    library: useLibraryStore,
    player: usePlayerStore,
    lyrics: useLyricsStore,
    downloads: useDownloadStore
  }
  ;(window as unknown as { __obsidianDebug?: unknown }).__obsidianDebug = { buildStoryCardDataUrl }
  ;(window as unknown as { __obsidianAudio?: unknown }).__obsidianAudio = {
    getEngine,
    getDspGraph,
    getDspRms,
    getCurrentDspConfig
  }
}
