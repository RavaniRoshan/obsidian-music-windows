import type { Track } from '@shared/types'
import { Artwork } from './Artwork'
import { classNames, formatCount } from '../lib/format'

export function BrowseCard({ track, onClick, size = 'md' }: { track: Track; onClick: () => void; size?: 'sm' | 'md' }) {
  const round = track.type === 'artist'
  return (
    <button
      type="button"
      onClick={onClick}
      title={`Open ${track.title}`}
      data-track-type={track.type ?? 'song'}
      className={classNames(
        'group shrink-0 rounded-2xl p-2 text-left transition-colors hover:bg-white/5',
        size === 'sm' ? 'w-[132px]' : 'w-[156px]'
      )}
    >
      <div className="relative">
        <Artwork track={track} className={classNames('aspect-square w-full shadow-lg', round ? 'rounded-full' : 'rounded-xl')} iconSize={26} />
      </div>
      <div className="mt-2 truncate text-[13px] font-semibold">{track.title}</div>
      <div className="truncate text-[11.5px] text-[var(--text-secondary)]">
        {track.artist || (track.views ? `${formatCount(track.views)} views` : track.type === 'album' ? 'Album' : track.type === 'artist' ? 'Artist' : 'Playlist')}
      </div>
    </button>
  )
}
