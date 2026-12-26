import { useState } from 'react'
import type { Track } from '@shared/types'
import { AddToPlaylistDialog } from '../components/AddToPlaylistDialog'

export function useAddToPlaylistDialog() {
  const [track, setTrack] = useState<Track | null>(null)
  const [open, setOpen] = useState(false)

  const openFor = (t: Track): void => {
    setTrack(t)
    setOpen(true)
  }

  const dialog = <AddToPlaylistDialog open={open} track={track} onClose={() => setOpen(false)} />
  return { openFor, dialog }
}
