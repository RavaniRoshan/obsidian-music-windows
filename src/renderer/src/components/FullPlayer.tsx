import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import {
  ChevronDown,
  Clock,
  Download,
  Gauge,
  Heart,
  ListMusic,
  ListPlus,
  Mic2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  VolumeX
} from 'lucide-react'
import { usePlayerStore } from '../stores/playerStore'
import { useLibraryStore } from '../stores/libraryStore'
import { useAppStore } from '../stores/appStore'
import { Artwork } from './Artwork'
import { IconButton, Spinner } from './ui'
import { formatTime, classNames, artworkUrlFor } from '../lib/format'
import { AddToPlaylistDialog } from './AddToPlaylistDialog'
import { LyricsPanel } from './LyricsPanel'
import { DropdownMenu, Modal } from './ui'
import { useDownloadStore } from '../stores/downloadStore'

export function FullPlayer() {
  const open = usePlayerStore((s) => s.fullPlayerOpen)
  const currentTrack = usePlayerStore((s) => s.currentTrack)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const isLoading = usePlayerStore((s) => s.isLoading)
  const positionMs = usePlayerStore((s) => s.positionMs)
  const durationMs = usePlayerStore((s) => s.durationMs)
  const stream = usePlayerStore((s) => s.stream)
  const canvasUrl = usePlayerStore((s) => s.canvasUrl)
  const shuffle = usePlayerStore((s) => s.shuffle)
  const repeat = usePlayerStore((s) => s.repeat)
  const volume = usePlayerStore((s) => s.volume)
  const muted = usePlayerStore((s) => s.muted)
  const lyricsOpen = usePlayerStore((s) => s.lyricsOpen)
  const togglePlay = usePlayerStore((s) => s.togglePlay)
  const next = usePlayerStore((s) => s.next)
  const previous = usePlayerStore((s) => s.previous)
  const seek = usePlayerStore((s) => s.seek)
  const setVolume = usePlayerStore((s) => s.setVolume)
  const toggleMute = usePlayerStore((s) => s.toggleMute)
  const toggleFullPlayer = usePlayerStore((s) => s.toggleFullPlayer)
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle)
  const playbackSpeed = usePlayerStore((s) => s.playbackSpeed)
  const setPlaybackSpeed = usePlayerStore((s) => s.setPlaybackSpeed)
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat)
  const toggleQueue = usePlayerStore((s) => s.toggleQueue)
  const toggleLyrics = usePlayerStore((s) => s.toggleLyrics)
  const sleepTimerActive = usePlayerStore((s) => s.sleepTimerActive)
  const sleepTimerRemainingMs = usePlayerStore((s) => s.sleepTimerRemainingMs)
  const sleepTimerEndOfTrack = usePlayerStore((s) => s.sleepTimerEndOfTrack)
  const startSleepTimer = usePlayerStore((s) => s.startSleepTimer)
  const startSleepTimerEndOfTrack = usePlayerStore((s) => s.startSleepTimerEndOfTrack)
  const cancelSleepTimer = usePlayerStore((s) => s.cancelSleepTimer)
  const [pipelineOpen, setPipelineOpen] = useState(false)
  const likedIds = useLibraryStore((s) => s.likedIds)
  const toggleLike = useLibraryStore((s) => s.toggleLike)
  const navigate = useAppStore((s) => s.navigate)
  const pushToast = useAppStore((s) => s.pushToast)
  const appSettings = useAppStore((s) => s.settings)
  const enqueueDownload = useDownloadStore((s) => s.enqueue)
  const [addOpen, setAddOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') toggleFullPlayer(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, toggleFullPlayer])

  if (!open) return null

  const artUrl = artworkUrlFor(currentTrack)
  const liked = currentTrack ? likedIds.has(currentTrack.videoId) : false
  const progressPct = durationMs > 0 ? Math.min(100, (positionMs / durationMs) * 100) : 0
  const qualityLabel = stream
    ? stream.format.isLossless
      ? `${stream.format.bitDepth && stream.format.bitDepth > 16 ? 'Hi-Res ' : ''}Lossless${stream.format.sampleRateHz ? ` · ${Math.round(stream.format.sampleRateHz / 1000)} kHz` : ''}`
      : stream.format.isDolbyAtmos
        ? 'Dolby Atmos'
        : stream.format.codec
          ? `${stream.format.codec.toUpperCase()}${stream.format.kbps ? ` ${stream.format.kbps} kbps` : ''}`
          : 'Audio'
    : ''

  return (
    <div className="fixed inset-x-0 bottom-0 top-[38px] z-40 overflow-hidden bg-black animate-slide-up">
      {/* blurred artwork backdrop */}
      {artUrl ? (
        <img src={artUrl} alt="" className="absolute inset-0 h-full w-full scale-125 object-cover opacity-30 blur-[90px]" draggable={false} />
      ) : (
        <div className="absolute inset-0 obsidian-gradient" />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-black/35 via-black/60 to-black/95" />

      <div className="relative flex h-full flex-col">
        {/* header */}
        <div className="flex items-center justify-between px-7 pt-5">
          <div className="flex items-center gap-2">
            <IconButton title="Close player" onClick={() => toggleFullPlayer(false)}>
              <ChevronDown size={22} />
            </IconButton>
            <div className="text-[12px] font-semibold uppercase tracking-[0.22em] text-[var(--text-secondary)]">Now Playing</div>
          </div>
          <div className="flex items-center gap-2">
            {qualityLabel ? (
              <button
                type="button"
                onClick={() => setPipelineOpen(true)}
                title="Audio pipeline details"
                className="rounded-full border border-white/10 bg-white/6 px-3 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-white/12 hover:text-white"
              >
                {qualityLabel}
                {stream ? ` · ${stream.sourceName}` : ''}
              </button>
            ) : null}
            <IconButton
              title="Equalizer"
              onClick={() => {
                toggleFullPlayer(false)
                navigate({ name: 'equalizer' })
              }}
            >
              <SlidersHorizontal size={18} />
            </IconButton>
          </div>
        </div>

        {/* main content */}
        <div className="flex min-h-0 flex-1 gap-8 px-8 pb-4 pt-6">
          <div className="flex w-[46%] max-w-[520px] flex-col items-center justify-center gap-6">
            <div className="relative aspect-square w-full max-w-[380px]">
              <div className="absolute inset-0 rounded-[28px] bg-[var(--accent)]/20 blur-3xl" />
              {canvasUrl ? (
                <video
                  src={canvasUrl}
                  autoPlay
                  muted
                  loop
                  playsInline
                  data-testid="canvas-video"
                  className="relative h-full w-full rounded-[28px] object-cover shadow-2xl ring-1 ring-white/10"
                />
              ) : (
                <Artwork track={currentTrack} className="relative h-full w-full rounded-[28px] shadow-2xl ring-1 ring-white/10" iconSize={64} />
              )}
            </div>
            <div className="w-full max-w-[420px] text-center">
              <div className="truncate text-[24px] font-bold leading-tight" style={{ fontFamily: 'var(--font-display)' }}>
                {currentTrack?.title ?? 'Nothing playing'}
              </div>
              <div className="mt-1 truncate text-[15px] text-[var(--text-secondary)]">{currentTrack?.artist ?? ''}</div>
              {currentTrack?.album ? (
                <div className="mt-0.5 truncate text-[12.5px] text-[var(--text-muted)]">{currentTrack.album}</div>
              ) : null}
            </div>
          </div>

          {/* right column: lyrics / details */}
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="mb-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => toggleLyrics(true)}
                className={classNames(
                  'rounded-full px-3.5 py-1.5 text-[12px] font-medium transition-colors',
                  lyricsOpen ? 'bg-[var(--accent)] text-black' : 'bg-white/6 text-[var(--text-secondary)] hover:text-white'
                )}
              >
                Lyrics
              </button>
              <button
                type="button"
                onClick={() => toggleQueue(true)}
                className="rounded-full bg-white/6 px-3.5 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:text-white"
              >
                Queue
              </button>
              <button
                type="button"
                disabled={!currentTrack}
                onClick={() => {
                  if (!currentTrack) return
                  void enqueueDownload({
                    videoId: currentTrack.videoId,
                    title: currentTrack.title,
                    artist: currentTrack.artist,
                    thumbnailUrl: currentTrack.thumbnailUrl ?? null,
                    album: currentTrack.album ?? null,
                    durationSec: currentTrack.durationSec ?? null,
                    playlistName: 'Downloads'
                  })
                }}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/6 px-3.5 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:text-white disabled:opacity-40"
              >
                <Download size={14} /> Download
              </button>
              <button
                type="button"
                disabled={!currentTrack}
                onClick={() => setAddOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/6 px-3.5 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:text-white disabled:opacity-40"
              >
                <ListPlus size={14} /> Add to playlist
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto rounded-3xl border border-white/6 bg-black/25 p-6">
              {lyricsOpen ? (
                <LyricsPanel />
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                  <Mic2 size={34} className="text-[var(--text-muted)]" />
                  <div className="text-[15px] font-medium text-[var(--text-secondary)]">Synced lyrics</div>
                  <div className="max-w-sm text-[13px] text-[var(--text-muted)]">
                    Press <span className="font-semibold text-[var(--text-secondary)]">Lyrics</span> to view line- and word-synced lyrics,
                    or open the queue to manage what plays next.
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleLyrics(true)}
                    className="mt-2 rounded-full bg-[var(--accent)] px-5 py-2 text-[13px] font-semibold text-black"
                  >
                    Show lyrics
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* bottom controls */}
        <div className="flex flex-col gap-4 border-t border-white/6 bg-black/35 px-8 pb-7 pt-5 backdrop-blur-xl">
          <div className="flex items-center gap-4">
            <span className="w-[46px] text-right text-[12px] tabular-nums text-[var(--text-secondary)]">{formatTime(positionMs)}</span>
            <input
              type="range"
              className="obsidian-range flex-1"
              min={0}
              max={Math.max(durationMs, 1)}
              step={250}
              value={Math.min(positionMs, durationMs || 1)}
              onChange={(e) => seek(Number(e.target.value))}
              style={{ background: `linear-gradient(to right, var(--accent) ${progressPct}%, rgba(255,255,255,0.14) ${progressPct}%)`, height: '5px' }}
              aria-label="Seek"
              disabled={!currentTrack}
            />
            <span className="w-[46px] text-[12px] tabular-nums text-[var(--text-secondary)]">{formatTime(durationMs)}</span>
          </div>

          <div className="flex items-center justify-between">
            <div className="relative flex w-[200px] items-center gap-1">
              <IconButton title={shuffle ? 'Shuffle on' : 'Shuffle'} active={shuffle} onClick={toggleShuffle}>
                <Shuffle size={18} />
              </IconButton>
              <IconButton title={repeat === 'one' ? 'Repeat one' : repeat === 'all' ? 'Repeat all' : 'Repeat off'} active={repeat !== 'off'} onClick={cycleRepeat}>
                {repeat === 'one' ? <Repeat1 size={18} /> : <Repeat size={18} />}
              </IconButton>
              <IconButton title={liked ? 'Unlike' : 'Like'} onClick={() => currentTrack && void toggleLike(currentTrack).catch((e) => pushToast(String(e), 'error'))}>
                <Heart size={18} className={liked ? 'fill-[#ff5c7a] text-[#ff5c7a]' : ''} />
              </IconButton>
              <DropdownMenu
                side="top"
                align="center"
                trigger={
                  <button
                    type="button"
                    aria-label="Playback speed"
                    className={classNames(
                      'inline-flex h-9 min-w-[40px] items-center justify-center rounded-full px-2 text-[11.5px] font-semibold transition-colors no-drag',
                      playbackSpeed === 1 ? 'text-[var(--text-secondary)] hover:bg-white/8 hover:text-[var(--text-primary)]' : 'bg-[var(--accent)]/20 text-[var(--accent-light)]'
                    )}
                  >
                    {playbackSpeed === 1 ? <Gauge size={18} /> : `${playbackSpeed}×`}
                  </button>
                }
                items={[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((speed) => ({
                  label: `${speed}×`,
                  hint: speed === playbackSpeed ? '✓' : '',
                  onSelect: () => setPlaybackSpeed(speed)
                }))}
              />
              <DropdownMenu
                side="top"
                align="start"
                contentClassName="w-[230px]"
                trigger={
                  <button
                    type="button"
                    aria-label="Sleep timer"
                    className={classNames(
                      'inline-flex h-9 w-9 items-center justify-center rounded-full transition-colors no-drag',
                      sleepTimerActive ? 'bg-[var(--accent)] text-black' : 'text-[var(--text-secondary)] hover:bg-white/8 hover:text-[var(--text-primary)]'
                    )}
                  >
                    <Clock size={18} />
                  </button>
                }
                items={[
                  { label: 'Sleep timer', disabled: true },
                  ...[15, 30, 45, 60].map((min) => ({
                    label: `${min} minutes`,
                    hint: <Clock size={12} />,
                    onSelect: () => startSleepTimer(min * 60_000)
                  })),
                  { label: 'End of track', hint: <ChevronDown size={12} />, onSelect: () => startSleepTimerEndOfTrack() },
                  ...(sleepTimerActive
                    ? [
                        { separator: true as const },
                        { label: 'Cancel timer', danger: true, hint: <X size={12} />, onSelect: () => cancelSleepTimer() }
                      ]
                    : [])
                ]}
              />
              {sleepTimerActive ? (
                <span className="ml-0.5 whitespace-nowrap text-[11px] tabular-nums text-[var(--accent-light)]">
                  {sleepTimerEndOfTrack ? 'End of track' : formatMs(sleepTimerRemainingMs)}
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-4">
              <IconButton title="Previous" onClick={() => void previous()} disabled={!currentTrack} size="lg">
                <SkipBack size={26} className="fill-current" />
              </IconButton>
              <button
                type="button"
                title={isPlaying ? 'Pause' : 'Play'}
                onClick={() => void togglePlay()}
                disabled={!currentTrack}
                className={classNames(
                  'flex h-16 w-16 items-center justify-center rounded-full bg-white text-black shadow-2xl transition-transform hover:scale-105 active:scale-95',
                  !currentTrack && 'opacity-40'
                )}
              >
                {isLoading ? <Spinner size={24} /> : isPlaying ? <Pause size={28} className="fill-current" /> : <Play size={28} className="fill-current ml-1" />}
              </button>
              <IconButton title="Next" onClick={() => void next()} disabled={!currentTrack} size="lg">
                <SkipForward size={26} className="fill-current" />
              </IconButton>
            </div>

            <div className="flex w-[200px] items-center justify-end gap-2">
              <IconButton title={muted ? 'Unmute' : 'Mute'} onClick={toggleMute}>
                {muted || volume === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}
              </IconButton>
              <input
                type="range"
                className="obsidian-range w-[110px]"
                min={0}
                max={1}
                step={0.01}
                value={muted ? 0 : volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                style={{ background: `linear-gradient(to right, var(--accent) ${(muted ? 0 : volume) * 100}%, rgba(255,255,255,0.14) ${(muted ? 0 : volume) * 100}%)` }}
                aria-label="Volume"
              />
              <IconButton title="Queue" onClick={() => toggleQueue(true)}>
                <ListMusic size={18} />
              </IconButton>
            </div>
          </div>
        </div>
      </div>

      <AddToPlaylistDialog open={addOpen} track={currentTrack} onClose={() => setAddOpen(false)} />

      <Modal open={pipelineOpen} title="Audio pipeline" onClose={() => setPipelineOpen(false)}>
        {stream ? (
          <div className="flex flex-col gap-1.5 text-[12.5px]">
            {(
              [
                ['Track', `${currentTrack?.title ?? ''} — ${currentTrack?.artist ?? ''}`],
                ['Source', `${stream.sourceName} (${stream.sourceKind})`],
                ['Codec', stream.format.codec ? stream.format.codec.toUpperCase() : 'Unknown'],
                ['Bitrate', stream.format.kbps ? `${stream.format.kbps} kbps` : 'Unknown'],
                ['Sample rate', stream.format.sampleRateHz ? `${stream.format.sampleRateHz} Hz` : 'Unknown'],
                ['Bit depth', stream.format.bitDepth ? `${stream.format.bitDepth}-bit` : 'Unknown'],
                ['Channels', stream.format.channels ? String(stream.format.channels) : 'Unknown'],
                ['Lossless', stream.format.isLossless ? 'Yes' : 'No'],
                ['Dolby Atmos', stream.format.isDolbyAtmos ? 'Yes' : 'No'],
                ['Below request', stream.belowRequest ? 'Yes (best available)' : 'No'],
                ['Upstream host', stream.urlHost ?? 'Local file'],
                ['Local proxy', stream.proxyUrl.replace(/\/audio\/[0-9a-f]+$/, '/audio/…')],
                ['Output precision', appSettings?.output_pcm_mode === 'FLOAT_32' ? '32-bit float' : '16-bit PCM'],
                ['SBC conditioning', appSettings?.sbc_mode_enabled ? 'On' : 'Off'],
                ['AutoMix', appSettings?.automix_enabled ? 'On' : 'Off'],
                ['Duration', stream.durationSec ? `${stream.durationSec} s` : 'Unknown']
              ] as [string, string][]
            ).map(([k, v]) => (
              <div key={k} className="flex items-start justify-between gap-4 border-b border-[var(--border)] py-1.5 last:border-b-0">
                <span className="text-[var(--text-muted)]">{k}</span>
                <span className="break-all text-right font-medium text-[var(--text-primary)]">{v}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-[13px] text-[var(--text-muted)]">No active stream.</div>
        )}
      </Modal>
    </div>
  )
}

function formatMs(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  const m = Math.floor(total / 60)
  const sec = total % 60
  return `${m}:${String(sec).padStart(2, '0')}`
}
