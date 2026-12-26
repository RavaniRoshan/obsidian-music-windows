import { ChevronUp, Heart, ListMusic, Mic2, Pause, Play, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react'
import { usePlayerStore } from '../stores/playerStore'
import { useLibraryStore } from '../stores/libraryStore'
import { useAppStore } from '../stores/appStore'
import { Artwork } from './Artwork'
import { IconButton, PlayPauseBars, Spinner } from './ui'
import { formatTime, classNames } from '../lib/format'

export function NowPlayingBar() {
  const currentTrack = usePlayerStore((s) => s.currentTrack)
  const isPlaying = usePlayerStore((s) => s.isPlaying)
  const isLoading = usePlayerStore((s) => s.isLoading)
  const positionMs = usePlayerStore((s) => s.positionMs)
  const durationMs = usePlayerStore((s) => s.durationMs)
  const volume = usePlayerStore((s) => s.volume)
  const muted = usePlayerStore((s) => s.muted)
  const stream = usePlayerStore((s) => s.stream)
  const fullPlayerOpen = usePlayerStore((s) => s.fullPlayerOpen)
  const togglePlay = usePlayerStore((s) => s.togglePlay)
  const next = usePlayerStore((s) => s.next)
  const previous = usePlayerStore((s) => s.previous)
  const seek = usePlayerStore((s) => s.seek)
  const setVolume = usePlayerStore((s) => s.setVolume)
  const toggleMute = usePlayerStore((s) => s.toggleMute)
  const toggleFullPlayer = usePlayerStore((s) => s.toggleFullPlayer)
  const toggleQueue = usePlayerStore((s) => s.toggleQueue)
  const toggleLyrics = usePlayerStore((s) => s.toggleLyrics)
  const queueOpen = usePlayerStore((s) => s.queueOpen)
  const likedIds = useLibraryStore((s) => s.likedIds)
  const toggleLike = useLibraryStore((s) => s.toggleLike)
  const pushToast = useAppStore((s) => s.pushToast)

  const liked = currentTrack ? likedIds.has(currentTrack.videoId) : false
  const qualityLabel = stream?.format
    ? stream.format.isLossless
      ? stream.format.bitDepth && stream.format.bitDepth > 16
        ? 'Hi-Res Lossless'
        : 'Lossless'
      : stream.format.isDolbyAtmos
        ? 'Dolby Atmos'
        : stream.format.codec
          ? `${stream.format.codec.toUpperCase()}${stream.format.kbps ? ` ${stream.format.kbps}k` : ''}`
          : null
    : null

  const progressPct = durationMs > 0 ? Math.min(100, (positionMs / durationMs) * 100) : 0

  const onLike = (): void => {
    if (!currentTrack) return
    toggleLike(currentTrack).catch((e) => pushToast(e instanceof Error ? e.message : String(e), 'error'))
  }

  return (
    <footer
      data-testid="now-playing-bar"
      className="relative flex h-[86px] shrink-0 items-center gap-4 border-t border-[var(--border)] bg-[var(--bg-surface-1)]/80 px-4 backdrop-blur-xl"
    >
      {/* thin progress line on top edge */}
      <div className="absolute left-0 top-0 h-[2px] w-full bg-white/5">
        <div className="h-full bg-[var(--accent)] transition-[width] duration-150" style={{ width: `${progressPct}%` }} />
      </div>

      {/* Left: artwork + title */}
      <button
        type="button"
        onClick={() => toggleFullPlayer()}
        className={classNames('flex min-w-0 flex-1 items-center gap-3 rounded-xl p-1.5 text-left transition-colors hover:bg-white/5', !currentTrack && 'cursor-default opacity-70')}
      >
        <Artwork track={currentTrack} className="h-[54px] w-[54px] shrink-0 rounded-xl shadow-lg" iconSize={24} />
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {isPlaying ? <PlayPauseBars playing /> : null}
            <span className="truncate text-[14px] font-semibold">{currentTrack?.title ?? 'Nothing playing'}</span>
          </div>
          <div className="truncate text-[12.5px] text-[var(--text-secondary)]">
            {currentTrack?.artist ?? 'Pick a song to start listening'}
          </div>
          {stream ? (
            <div className="mt-0.5 truncate text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
              {qualityLabel ? `${qualityLabel} · ` : ''}
              {stream.sourceName}
            </div>
          ) : null}
        </div>
      </button>

      {currentTrack ? (
        <IconButton title={liked ? 'Unlike' : 'Like'} onClick={onLike} className="shrink-0">
          <Heart size={18} className={liked ? 'fill-[#ff5c7a] text-[#ff5c7a]' : ''} />
        </IconButton>
      ) : null}

      {/* Center: transport */}
      <div className="flex shrink-0 items-center gap-2">
        <IconButton title="Previous" onClick={() => void previous()} disabled={!currentTrack}>
          <SkipBack size={20} className="fill-current" />
        </IconButton>
        <button
          type="button"
          title={isPlaying ? 'Pause' : 'Play'}
          onClick={() => void togglePlay()}
          disabled={!currentTrack}
          className={classNames(
            'flex h-11 w-11 items-center justify-center rounded-full bg-white text-black shadow-lg transition-transform hover:scale-105 active:scale-95',
            !currentTrack && 'opacity-40'
          )}
        >
          {isLoading ? <Spinner size={18} /> : isPlaying ? <Pause size={21} className="fill-current" /> : <Play size={21} className="fill-current ml-[2px]" />}
        </button>
        <IconButton title="Next" onClick={() => void next()} disabled={!currentTrack}>
          <SkipForward size={20} className="fill-current" />
        </IconButton>
      </div>

      {/* Seek */}
      <div className="hidden shrink-0 items-center gap-2.5 md:flex w-[260px] lg:w-[320px]">
        <span className="w-[38px] text-right text-[11px] tabular-nums text-[var(--text-secondary)]">{formatTime(positionMs)}</span>
        <input
          type="range"
          className="obsidian-range flex-1"
          min={0}
          max={Math.max(durationMs, 1)}
          step={250}
          value={Math.min(positionMs, durationMs || 1)}
          onChange={(e) => seek(Number(e.target.value))}
          style={{ background: `linear-gradient(to right, var(--accent) ${progressPct}%, rgba(255,255,255,0.14) ${progressPct}%)` }}
          aria-label="Seek"
          disabled={!currentTrack}
        />
        <span className="w-[38px] text-[11px] tabular-nums text-[var(--text-secondary)]">{formatTime(durationMs)}</span>
      </div>

      {/* Right: volume + panels */}
      <div className="flex shrink-0 items-center gap-1.5">
        <div className="hidden items-center gap-2 lg:flex">
          <IconButton title={muted ? 'Unmute' : 'Mute'} onClick={toggleMute}>
            {muted || volume === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </IconButton>
          <input
            type="range"
            className="obsidian-range w-[86px]"
            min={0}
            max={1}
            step={0.01}
            value={muted ? 0 : volume}
            onChange={(e) => setVolume(Number(e.target.value))}
            style={{ background: `linear-gradient(to right, var(--accent) ${(muted ? 0 : volume) * 100}%, rgba(255,255,255,0.14) ${(muted ? 0 : volume) * 100}%)` }}
            aria-label="Volume"
          />
        </div>
        <IconButton title="Lyrics" onClick={() => { toggleLyrics(true); toggleFullPlayer(true) }}>
          <Mic2 size={18} />
        </IconButton>
        <IconButton title="Queue" active={queueOpen} onClick={() => toggleQueue()}>
          <ListMusic size={18} />
        </IconButton>
        <IconButton title={fullPlayerOpen ? 'Minimize player' : 'Open full player'} onClick={() => toggleFullPlayer()}>
          <ChevronUp size={20} className={classNames('transition-transform', fullPlayerOpen && 'rotate-180')} />
        </IconButton>
      </div>
    </footer>
  )
}
