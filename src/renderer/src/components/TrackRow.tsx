import { Download, Ellipsis, Heart, ListMusic, ListPlus, Play, SkipForward, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Track } from '@shared/types'
import { Artwork } from './Artwork'
import { ContextMenu, DropdownMenu, IconButton, PlayPauseBars, type MenuItemDef } from './ui'
import { classNames, formatSeconds } from '../lib/format'

export interface TrackRowProps {
  track: Track
  index?: number
  active?: boolean
  playing?: boolean
  liked?: boolean
  onPlay: () => void
  onPlayNext?: () => void
  onToggleLike?: () => void
  onAddToPlaylist?: () => void
  onAddToQueue?: () => void
  onDownload?: () => void
  onRemove?: () => void
  extra?: ReactNode
}

export function TrackRow({
  track,
  index,
  active,
  playing,
  liked,
  onPlay,
  onPlayNext,
  onToggleLike,
  onAddToPlaylist,
  onAddToQueue,
  onDownload,
  onRemove,
  extra
}: TrackRowProps) {
  const menuItems: MenuItemDef[] = [
    { label: 'Play', icon: <Play size={14} />, onSelect: onPlay },
    ...(onPlayNext ? [{ label: 'Play next', icon: <SkipForward size={14} />, onSelect: onPlayNext }] : []),
    ...(onAddToQueue ? [{ label: 'Add to queue', icon: <ListMusic size={14} />, onSelect: onAddToQueue }] : []),
    ...(onAddToPlaylist ? [{ label: 'Add to playlist', icon: <ListPlus size={14} />, onSelect: onAddToPlaylist }] : []),
    ...(onDownload ? [{ label: 'Download', icon: <Download size={14} />, onSelect: onDownload }] : []),
    { separator: true },
    ...(onToggleLike ? [{ label: liked ? 'Remove from Liked Songs' : 'Add to Liked Songs', icon: <Heart size={14} />, onSelect: onToggleLike }] : []),
    ...(onRemove ? [{ label: 'Remove', icon: <Trash2 size={14} />, danger: true, onSelect: onRemove }] : [])
  ]

  const row = (
    <li
      className={classNames(
        'group flex items-center gap-3 rounded-xl px-2.5 py-1.5 transition-colors',
        active ? 'bg-[var(--accent)]/14 ring-1 ring-[var(--accent)]/25' : 'hover:bg-white/5'
      )}
    >
      <button type="button" onClick={onPlay} className="flex min-w-0 flex-1 items-center gap-3 text-left" title={`Play ${track.title}`}>
        <span className="flex w-6 shrink-0 items-center justify-center text-[11.5px] tabular-nums text-[var(--text-muted)]">
          {active ? <PlayPauseBars playing={!!playing} /> : index != null ? index + 1 : <Play size={13} className="opacity-0 group-hover:opacity-100" />}
        </span>
        <Artwork track={track} className="h-11 w-11 shrink-0 rounded-lg" iconSize={18} />
        <div className="min-w-0 flex-1">
          <div className={classNames('truncate text-[13.5px] font-medium', active ? 'text-[var(--accent-light)]' : 'text-[var(--text-primary)]')}>
            {track.title}
          </div>
          <div className="truncate text-[12px] text-[var(--text-secondary)]">
            {track.artist}
            {track.album ? <span className="text-[var(--text-muted)]"> · {track.album}</span> : null}
            {track.isLocal ? <span className="ml-2 rounded bg-white/8 px-1.5 py-[1px] text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Local</span> : null}
          </div>
        </div>
        {track.durationSec ? <span className="shrink-0 text-[11.5px] tabular-nums text-[var(--text-muted)]">{formatSeconds(track.durationSec)}</span> : null}
      </button>

      <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
        {onToggleLike ? (
          <IconButton size="sm" title={liked ? 'Unlike' : 'Like'} onClick={onToggleLike}>
            <Heart size={15} className={liked ? 'fill-[#ff5c7a] text-[#ff5c7a]' : ''} />
          </IconButton>
        ) : null}
        {onAddToQueue ? (
          <IconButton size="sm" title="Add to queue" onClick={onAddToQueue}>
            <ListMusic size={15} />
          </IconButton>
        ) : null}
        {onDownload ? (
          <IconButton size="sm" title="Download" onClick={onDownload}>
            <Download size={15} />
          </IconButton>
        ) : null}
        <DropdownMenu
          align="end"
          trigger={
            <button
              type="button"
              aria-label={`More actions for ${track.title}`}
              className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-white/8 hover:text-white"
            >
              <Ellipsis size={15} />
            </button>
          }
          items={menuItems}
        />
      </div>
      {extra}
    </li>
  )

  return <ContextMenu items={menuItems}>{row}</ContextMenu>
}
