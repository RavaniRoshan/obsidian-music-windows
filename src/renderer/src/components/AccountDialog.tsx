import { useState } from 'react'
import { CircleAlert, LogIn, RefreshCw, ShieldCheck, User } from 'lucide-react'
import { Modal, Spinner } from './ui'
import { useAppStore } from '../stores/appStore'

/** Google "G" mark (used on the sign-in button). */
export function GoogleGIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
      />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 40.4 44 36 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  )
}

const BENEFITS = [
  'Your personal Home shelves, exactly like YouTube Music when signed in',
  'Import your Liked Songs and all your YouTube Music playlists',
  'Playlists, albums and artists load with your account context',
  'Your sign-in is saved once and renewed automatically; sign out at any time'
]

/**
 * Optional Google/YouTube Music sign-in dialog.
 * Everything in the app works anonymously; signing in adds the personal YouTube Music profile.
 */
export function AccountDialog() {
  const open = useAppStore((s) => s.accountDialogOpen)
  const close = useAppStore((s) => s.closeAccountDialog)
  const account = useAppStore((s) => s.youtubeAccount)
  const syncing = useAppStore((s) => s.youtubeSyncing)
  const syncResult = useAppStore((s) => s.youtubeSyncResult)
  const signIn = useAppStore((s) => s.signInYouTube)
  const signOut = useAppStore((s) => s.signOutYouTube)
  const sync = useAppStore((s) => s.syncYouTubeLibrary)
  const [signingIn, setSigningIn] = useState(false)
  const [signingOut, setSigningOut] = useState(false)

  const onSignIn = async (): Promise<void> => {
    if (signingIn) return
    setSigningIn(true)
    try {
      await signIn()
    } finally {
      setSigningIn(false)
    }
  }

  const onSignOut = async (): Promise<void> => {
    if (signingOut) return
    setSigningOut(true)
    try {
      await signOut()
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <Modal open={open} title="YouTube Music account" onClose={close} width="max-w-[480px]">
      {account?.signedIn ? (
        <div className="flex flex-col gap-4" data-testid="account-dialog-signed-in">
          <div className="flex items-center gap-3">
            {account.avatarUrl ? (
              <img src={account.avatarUrl} referrerPolicy="no-referrer" alt="" className="h-14 w-14 rounded-full object-cover ring-1 ring-white/10" />
            ) : (
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/8 text-[var(--accent)]">
                <User size={24} />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-[16px] font-semibold">{account.name}</div>
              {account.email ? <div className="truncate text-[12.5px] text-[var(--text-secondary)]">{account.email}</div> : null}
              <div className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-[#2ecc71]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#7ee2a8]">
                <ShieldCheck size={12} /> Signed in to YouTube Music
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--border-alt)] bg-black/25 p-4 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
            Your session is saved in <span className="text-[var(--text-primary)]">youtube-session.json</span> inside the app data folder and used for
            Home, search, artists, albums, playlists and lyrics. You can sign out at any time.
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={syncing}
              onClick={() => void sync(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-[12.5px] font-semibold text-black hover:opacity-90 disabled:opacity-50"
            >
              {syncing ? <Spinner size={14} /> : <RefreshCw size={14} />}
              {syncing ? 'Syncing YouTube Music…' : 'Sync library now'}
            </button>
            <button
              type="button"
              disabled={signingOut}
              onClick={() => void onSignOut()}
              className="rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-[#ff6b6d] hover:bg-[#ff4d4f]/15 disabled:opacity-50"
            >
              {signingOut ? 'Signing out…' : 'Sign out'}
            </button>
            <button type="button" onClick={close} className="ml-auto rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-white/14">
              Done
            </button>
          </div>

          {syncResult ? (
            <div className="rounded-xl border border-[var(--border-alt)] bg-black/25 px-3.5 py-2.5 text-[12px] text-[var(--text-secondary)]">
              Liked Songs: {syncResult.likedAdded} added ({syncResult.likedTotal} found) · Playlists: {syncResult.playlistsImported} imported,{' '}
              {syncResult.playlistsRefreshed} refreshed{syncResult.playlistsFailed ? `, ${syncResult.playlistsFailed} failed` : ''} · {syncResult.totalTracks} tracks
            </div>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-4" data-testid="account-dialog-signed-out">
          {account?.needsRelogin ? (
            <div className="flex items-start gap-2 rounded-xl border border-[#ffb020]/40 bg-[#ffb020]/8 px-3.5 py-2.5 text-[12.5px] text-[#ffd08a]">
              <CircleAlert size={15} className="mt-0.5 shrink-0" />
              <span>Your YouTube session expired. Sign in again to restore your personal Home, Liked Songs and playlists.</span>
            </div>
          ) : null}
          <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
            Signing in is <span className="font-semibold text-[var(--text-primary)]">optional</span>. Everything works anonymously, but with your Google
            account the app becomes your YouTube Music profile:
          </p>
          <ul className="flex flex-col gap-1.5 text-[12.5px] text-[var(--text-secondary)]">
            {BENEFITS.map((b) => (
              <li key={b} className="flex items-start gap-2">
                <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
                <span>{b}</span>
              </li>
            ))}
          </ul>

          <button
            type="button"
            disabled={signingIn}
            onClick={() => void onSignIn()}
            className="inline-flex w-full items-center justify-center gap-2.5 rounded-full bg-white px-5 py-3 text-[13.5px] font-semibold text-black transition-transform hover:scale-[1.01] active:scale-[0.99] disabled:opacity-60"
          >
            {signingIn ? <Spinner size={16} className="text-black" /> : <GoogleGIcon size={16} />}
            {signingIn ? 'Opening Google sign-in…' : 'Sign in with Google'}
          </button>
          <button
            type="button"
            onClick={close}
            className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-white/8 px-5 py-2.5 text-[13px] font-semibold text-white hover:bg-white/14"
          >
            <LogIn size={14} /> Continue without an account
          </button>
          <p className="text-center text-[11.5px] text-[var(--text-muted)]">
            A Google sign-in window opens inside the app. Your password never leaves Google's page.
          </p>
        </div>
      )}
    </Modal>
  )
}
