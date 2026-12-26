import { useState, useEffect } from 'react'
import { Music2 } from 'lucide-react'
import { artworkUrlFor, classNames } from '../lib/format'

export function Artwork({
  track,
  className,
  iconSize = 22
}: {
  track: { artworkPath?: string | null; thumbnailUrl?: string | null } | null | undefined
  className?: string
  iconSize?: number
}) {
  const url = artworkUrlFor(track)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
  }, [url])
  if (!url || failed) {
    return (
      <div
        className={classNames(
          'flex items-center justify-center bg-gradient-to-br from-[#2a2a2a] to-[#141414] text-[var(--text-muted)] overflow-hidden',
          className
        )}
      >
        <Music2 size={iconSize} />
      </div>
    )
  }
  return (
    <img
      src={url}
      alt=""
      draggable={false}
      onError={() => setFailed(true)}
      className={classNames('artwork-img object-cover bg-[#141414]', className)}
    />
  )
}
