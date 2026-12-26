import { useEffect, useState } from 'react';
import { CircleAlert, Download, FolderOpen, Info, Languages, LogIn, Mic2, Monitor, Moon, RefreshCw, RotateCcw, Save, SlidersHorizontal, Sun, Upload, User, Video } from 'lucide-react';
import type { DbStats } from '@shared/types';
import type { SettingsMap } from '@shared/settings';
import { OFFERED_LYRICS_SOURCES } from '@shared/lyrics';
import { COMMON_TRANSLATION_LANGUAGES } from '@shared/translationLanguages';
import { api } from '../api/obsidian';
import { useAppStore } from '../stores/appStore'
import { StorageManager } from '../components/StorageManager';
import { useLibraryStore } from '../stores/libraryStore';
import { classNames, formatBytes } from '../lib/format';

const QUALITY_OPTIONS: { value: SettingsMap['audio_quality_wifi']; label: string; detail: string }[] = [
  { value: 'LOW', label: 'Low', detail: '~64 kbps · smallest data use' },
  { value: 'MEDIUM', label: 'Medium', detail: 'Best available · ~171 kbps Opus' },
  { value: 'HIGH', label: 'High', detail: 'JioSaavn up to 320 kbps, YouTube fallback' },
  { value: 'LOSSLESS', label: 'Lossless', detail: 'Lossless from your addons + JioSaavn, bit-exact where available' },
  { value: 'MONOCHROME_LOSSLESS', label: 'Native Lossless', detail: 'Native Hi-Res / Lossless FLAC with automatic best fallback' }
];

function SettingsRow({ title, subtitle, children }: { title: string; subtitle?: string; children?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 border-b border-[var(--border)] px-4 py-3.5 last:border-b-0">
      <div className="min-w-0">
        <div className="text-[13.5px] font-medium">{title}</div>
        {subtitle ? <div className="mt-0.5 text-[12px] leading-snug text-[var(--text-secondary)]">{subtitle}</div> : null}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function SettingsGroup({ title, children, icon }: { title: string; children: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <section className="card overflow-hidden">
      <div className="flex items-center gap-2 border-b border-[var(--border)] bg-white/[0.02] px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
        {icon}
        {title}
      </div>
      {children}
    </section>
  );
}

function ToggleButton({ checked, onChange, label }: { checked: boolean; onChange: () => void; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={classNames(
        'rounded-full px-4 py-1.5 text-[12px] font-semibold',
        checked ? 'bg-[var(--accent)] text-black' : 'bg-white/10 text-[var(--text-secondary)]'
      )}
    >
      {checked ? 'On' : 'Off'}
    </button>
  );
}

export function ProfilePage() {
  const info = useAppStore((s) => s.info);
  const settings = useAppStore((s) => s.settings);
  const setSetting = useAppStore((s) => s.setSetting);
  const pushToast = useAppStore((s) => s.pushToast);
  const localFolders = useLibraryStore((s) => s.localFolders);
  const youtubeAccount = useAppStore((s) => s.youtubeAccount);
  const youtubeSyncing = useAppStore((s) => s.youtubeSyncing);
  const youtubeSyncResult = useAppStore((s) => s.youtubeSyncResult);
  const updateStatus = useAppStore((s) => s.updateStatus);
  const checkForUpdates = useAppStore((s) => s.checkForUpdates);
  const installUpdate = useAppStore((s) => s.installUpdate);
  const openAccountDialog = useAppStore((s) => s.openAccountDialog);
  const signOutYouTube = useAppStore((s) => s.signOutYouTube);
  const syncYouTubeLibrary = useAppStore((s) => s.syncYouTubeLibrary);
  const pickAndAddFolder = useLibraryStore((s) => s.pickAndAddFolder);
  const removeFolder = useLibraryStore((s) => s.removeFolder);
  const scan = useLibraryStore((s) => s.scan);
  const [stats, setStats] = useState<DbStats | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateResult, setUpdateResult] = useState<{ tagName: string; name: string; htmlUrl: string; publishedAt: string; body: string } | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [spotifyStatus, setSpotifyStatus] = useState<{ connected: boolean; canvasEnabled: boolean } | null>(null);

  useEffect(() => {
    api.dbStats().then(setStats).catch(() => undefined);
  }, [settings]);

  useEffect(() => {
    api.spotify.status().then(setSpotifyStatus).catch(() => undefined);
  }, [settings?.spotify_spdc_token, settings?.show_canvas]);

  if (!settings || !info) {
    return <div className="flex h-full items-center justify-center text-[13px] text-[var(--text-muted)]">Loading settings…</div>;
  }

  const themeMode = settings.appearance_theme_mode;
  const quality = settings.audio_quality_wifi;
  const enabledLyrics: string[] = settings.lyrics_sources ?? OFFERED_LYRICS_SOURCES.map((s) => s.key);

  const onAddFolder = async (): Promise<void> => {
    try {
      const picked = await pickAndAddFolder();
      if (!picked) return;
      await scan();
      pushToast('Folder added and scanned', 'success');
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const onReset = async (): Promise<void> => {
    try {
      const next = await api.settings.reset();
      useAppStore.setState({ settings: next });
      useAppStore.getState().applyTheme();
      pushToast('Settings reset to defaults');
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const onPickDownloadFolder = async (): Promise<void> => {
    try {
      const picked = await api.library.pickFolder();
      if (!picked) return;
      await setSetting('download_directory', picked);
      pushToast(`Download folder set to ${picked}`, 'success');
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const onSpotifyConnect = async (): Promise<void> => {
    try {
      const connected = await api.spotify.connect();
      const st = await api.spotify.status();
      setSpotifyStatus(st);
      if (connected) pushToast('Spotify connected for Canvas', 'success');
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const onSpotifyDisconnect = async (): Promise<void> => {
    try {
      await api.spotify.disconnect();
      setSpotifyStatus(await api.spotify.status());
      pushToast('Spotify disconnected');
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const onCheckUpdate = async (): Promise<void> => {
    setCheckingUpdate(true);
    setUpdateError(null);
    setUpdateResult(null);
    try {
      await checkForUpdates();
      const res = await api.checkUpdate();
      setUpdateResult(res);
    } catch (error) {
      setUpdateError(error instanceof Error ? error.message : String(error));
    } finally {
      setCheckingUpdate(false);
    }
  };

  const onExport = async (): Promise<void> => {
    try {
      const file = await api.exportBackup();
      if (file) pushToast(`Exported data to ${file}`, 'success');
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const onImport = async (): Promise<void> => {
    try {
      const picked = await api.imports.pickBackupFile();
      if (!picked) return;
      const summary = await api.imports.importBackup(picked.content);
      await useLibraryStore.getState().refreshAll();
      pushToast(`Restored ${summary.history} history items, ${summary.playlists} playlists, ${summary.tracks} tracks`, 'success');
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const toggleLyricsSource = (key: string): void => {
    const has = enabledLyrics.includes(key);
    const next = has ? enabledLyrics.filter((k) => k !== key) : [...enabledLyrics, key];
    void setSetting('lyrics_sources', next).catch((e) => pushToast(String(e), 'error'));
  };

  return (
    <div className="mx-auto flex w-full max-w-[980px] flex-col gap-6 px-8 py-8">
      <div>
        <h1 className="text-[28px] font-bold" style={{ fontFamily: 'var(--font-display)' }}>
          Profile &amp; Settings
        </h1>
        <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
          Obsidian Music {info.version} · based on Obsidian Music for Android {info.androidVersion}
        </p>
      </div>

      <SettingsGroup title="Account" icon={<Info size={13} />}>
        {youtubeAccount?.signedIn ? (
          <>
            <div className="flex items-center gap-3 border-b border-[var(--border)] px-4 py-3.5">
              {youtubeAccount.avatarUrl ? (
                <img
                  src={youtubeAccount.avatarUrl}
                  referrerPolicy="no-referrer"
                  alt=""
                  className="h-11 w-11 shrink-0 rounded-full object-cover ring-1 ring-white/10"
                />
              ) : (
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/8 text-[var(--accent)]">
                  <User size={19} />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate text-[14px] font-semibold">{youtubeAccount.name}</div>
                {youtubeAccount.email ? <div className="truncate text-[12px] text-[var(--text-secondary)]">{youtubeAccount.email}</div> : null}
                <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  Signed in to YouTube Music · personalized home feed, Liked Songs and playlists
                </div>
              </div>
            </div>
            <SettingsRow title="YouTube Music library" subtitle="Import your Liked Songs and all playlists from your YouTube Music account.">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={youtubeSyncing}
                  onClick={() => void syncYouTubeLibrary(true)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-[12.5px] font-semibold text-black disabled:opacity-50"
                >
                  <RefreshCw size={14} className={youtubeSyncing ? 'animate-spin' : ''} />
                  {youtubeSyncing ? 'Syncing…' : 'Sync library'}
                </button>
                <button
                  type="button"
                  onClick={() => void signOutYouTube()}
                  className="rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-[#ff6b6d] hover:bg-[#ff4d4f]/15"
                >
                  Sign out
                </button>
              </div>
            </SettingsRow>
            {youtubeSyncResult ? (
              <div className="px-4 py-3 text-[12px] leading-relaxed text-[var(--text-secondary)]">
                Liked Songs: {youtubeSyncResult.likedAdded} added ({youtubeSyncResult.likedTotal} found) · Playlists: {youtubeSyncResult.playlistsImported} imported,{' '}
                {youtubeSyncResult.playlistsRefreshed} refreshed{youtubeSyncResult.playlistsFailed ? `, ${youtubeSyncResult.playlistsFailed} failed` : ''} ·{' '}
                {youtubeSyncResult.totalTracks} tracks
                {youtubeSyncResult.errors.length > 0 ? (
                  <div className="mt-1 text-[#ff8a8c]">{youtubeSyncResult.errors.slice(0, 3).join(' · ')}</div>
                ) : null}
              </div>
            ) : null}
          </>
        ) : (
          <SettingsRow
            title="YouTube Music account"
            subtitle={
              youtubeAccount?.needsRelogin
                ? 'Session expired — sign in to YouTube again to restore your home feed, Liked Songs and playlists.'
                : 'Anonymous access is active. Sign in once with your Google account (like logging in to YouTube Music) to get your personal home feed, Liked Songs and playlists.'
            }
          >
            <button
              type="button"
              onClick={() => openAccountDialog()}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-[12.5px] font-semibold text-black hover:opacity-90"
            >
              <LogIn size={14} /> Sign in with YouTube
            </button>
          </SettingsRow>
        )}
      </SettingsGroup>

      <SettingsGroup title="Appearance" icon={<Sun size={13} />}>
        <SettingsRow title="Theme" subtitle="Dark is the classic Obsidian look.">
          <div className="flex items-center gap-1 rounded-full bg-black/40 p-1">
            {[
              { value: 'dark' as const, label: 'Dark', icon: <Moon size={13} /> },
              { value: 'light' as const, label: 'Light', icon: <Sun size={13} /> },
              { value: 'system' as const, label: 'System', icon: <Monitor size={13} /> }
            ].map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => void setSetting('appearance_theme_mode', opt.value)}
                className={
                  themeMode === opt.value
                    ? 'inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-3 py-1.5 text-[12px] font-semibold text-black'
                    : 'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-white'
                }
              >
                {opt.icon}
                {opt.label}
              </button>
            ))}
          </div>
        </SettingsRow>
        <SettingsRow title="Reduced effects" subtitle="Turns off transition animations and the crossfade.">
          <ToggleButton checked={settings.reduced_effects} onChange={() => void setSetting('reduced_effects', !settings.reduced_effects)} />
        </SettingsRow>
        <SettingsRow title="Immersive player mode" subtitle="Expanded full-screen player look.">
          <ToggleButton checked={settings.immersive_mode_enabled} onChange={() => void setSetting('immersive_mode_enabled', !settings.immersive_mode_enabled)} />
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title="Playback" icon={<CircleAlert size={13} />}>
        <SettingsRow title="Audio quality" subtitle={QUALITY_OPTIONS.find((q) => q.value === quality)?.detail ?? ''}>
          <select
            value={quality}
            onChange={(e) => void setSetting('audio_quality_wifi', e.target.value)}
            className="rounded-xl border border-[var(--border-alt)] bg-black/40 px-3 py-2 text-[13px] outline-none focus:border-[var(--accent)]/60"
            aria-label="Audio quality"
          >
            {QUALITY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </SettingsRow>
        <SettingsRow title="Dolby Atmos streams" subtitle="Prefer Dolby Atmos streams from sources that offer them.">
          <ToggleButton checked={settings.dolby_atmos} onChange={() => void setSetting('dolby_atmos', !settings.dolby_atmos)} />
        </SettingsRow>
        <SettingsRow title="Bit-Perfect mode" subtitle="Bypasses all equalizer and audio effects (unity gain).">
          <ToggleButton checked={settings.bit_perfect_mode} onChange={() => void setSetting('bit_perfect_mode', !settings.bit_perfect_mode)} />
        </SettingsRow>
        <SettingsRow title="Crossfade" subtitle="Fades one track into the next.">
          <ToggleButton checked={settings.crossfade_enabled} onChange={() => void setSetting('crossfade_enabled', !settings.crossfade_enabled)} />
        </SettingsRow>
        <SettingsRow title="Crossfade duration">
          <select
            value={String(settings.crossfade_duration)}
            onChange={(e) => void setSetting('crossfade_duration', Number(e.target.value))}
            className="rounded-xl border border-[var(--border-alt)] bg-black/40 px-3 py-2 text-[13px] outline-none focus:border-[var(--accent)]/60"
            aria-label="Crossfade duration"
          >
            {[1, 2, 3, 4, 5, 6, 8, 10, 12].map((sec) => (
              <option key={sec} value={String(sec)}>
                {sec} seconds
              </option>
            ))}
          </select>
        </SettingsRow>
        <SettingsRow title="AutoMix [Beta]" subtitle="Beat-aware, equal-power transitions between tracks (uses the AutoMix transition plan).">
          <ToggleButton checked={settings.automix_enabled} onChange={() => void setSetting('automix_enabled', !settings.automix_enabled)} />
        </SettingsRow>
        {settings.automix_enabled ? (
          <>
            <SettingsRow title="Dynamic analysis" subtitle="Use each track's analysis for the transition; off = use the fallback transition time.">
              <ToggleButton checked={settings.automix_analysis_enabled} onChange={() => void setSetting('automix_analysis_enabled', !settings.automix_analysis_enabled)} />
            </SettingsRow>
            <SettingsRow title="Fallback transition time" subtitle="Used when dynamic analysis is off.">
              <select
                value={String(settings.automix_transition_time)}
                onChange={(e) => void setSetting('automix_transition_time', Number(e.target.value))}
                className="rounded-xl border border-[var(--border-alt)] bg-black/40 px-3 py-2 text-[13px] outline-none focus:border-[var(--accent)]/60"
                aria-label="AutoMix transition time"
              >
                {[2, 3, 4, 5, 6, 8, 10, 12, 15].map((sec) => (
                  <option key={sec} value={String(sec)}>
                    {sec} seconds
                  </option>
                ))}
              </select>
            </SettingsRow>
          </>
        ) : null}
        <SettingsRow title="Skip Silence" subtitle="Jumps over silent stretches while playing.">
          <ToggleButton checked={settings.skip_silence_enabled} onChange={() => void setSetting('skip_silence_enabled', !settings.skip_silence_enabled)} />
        </SettingsRow>
        <SettingsRow title="Spatial Audio" subtitle="Wider stereo image (Haas delay).">
          <ToggleButton checked={settings.spatial_audio_enabled} onChange={() => void setSetting('spatial_audio_enabled', !settings.spatial_audio_enabled)} />
        </SettingsRow>
        <SettingsRow title="8D Audio" subtitle="Rotates the stereo field. Adjust speed in the Equalizer.">
          <ToggleButton checked={settings.audio_8d_enabled} onChange={() => void setSetting('audio_8d_enabled', !settings.audio_8d_enabled)} />
        </SettingsRow>
        <SettingsRow title="Reverb" subtitle="Stereo room reverb. Presets and mix in the Equalizer.">
          <ToggleButton checked={settings.audio_reverb_enabled} onChange={() => void setSetting('audio_reverb_enabled', !settings.audio_reverb_enabled)} />
        </SettingsRow>
        <SettingsRow title="Download quality" subtitle="Used when saving songs to disk.">
          <select
            value={settings.download_quality}
            onChange={(e) => void setSetting('download_quality', e.target.value)}
            className="rounded-xl border border-[var(--border-alt)] bg-black/40 px-3 py-2 text-[13px] outline-none focus:border-[var(--accent)]/60"
            aria-label="Download quality"
          >
            <option value="STANDARD">Standard (~128 kbps Opus)</option>
            <option value="HIGH">High (best available)</option>
            <option value="LOSSLESS">Lossless (bit-exact if available)</option>
            <option value="MONOCHROME_LOSSLESS">Native Lossless (Hi-Res FLAC)</option>
          </select>
        </SettingsRow>
        <SettingsRow title="Download over Wi-Fi only" subtitle="Blocks downloads on metered connections (Windows network cost detection).">
          <ToggleButton checked={settings.download_wifi_only} onChange={() => void setSetting('download_wifi_only', !settings.download_wifi_only)} />
        </SettingsRow>
        <SettingsRow title="Download folder" subtitle={info.downloadsDir}>
          <button
            type="button"
            onClick={() => void onPickDownloadFolder()}
            className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-white/14"
          >
            <FolderOpen size={14} /> Choose folder
          </button>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title="Lyrics" icon={<Mic2 size={13} />}>
        <SettingsRow title="Synced lyrics" subtitle="Scroll and highlight lyrics with playback.">
          <ToggleButton checked={settings.synced_lyrics} onChange={() => void setSetting('synced_lyrics', !settings.synced_lyrics)} />
        </SettingsRow>
        <SettingsRow title="Blur unfocused lyrics" subtitle="Dims and blurs lines away from the current line.">
          <ToggleButton checked={settings.lyrics_blur} onChange={() => void setSetting('lyrics_blur', !settings.lyrics_blur)} />
        </SettingsRow>
        <SettingsRow title="Prefer syllable-synced lyrics" subtitle="Keeps searching for word-level timings when a provider only has line-level.">
          <ToggleButton checked={settings.prioritize_syllable_sync} onChange={() => void setSetting('prioritize_syllable_sync', !settings.prioritize_syllable_sync)} />
        </SettingsRow>
        <SettingsRow title="Lyrics style" subtitle="Visual style of the synced lyrics panel.">
          <select
            value={settings.lyrics_style}
            onChange={(e) => void setSetting('lyrics_style', e.target.value)}
            className="rounded-xl border border-[var(--border-alt)] bg-black/40 px-3 py-2 text-[13px] outline-none focus:border-[var(--accent)]/60"
            aria-label="Lyrics style"
          >
            <option value="Dynamic">Dynamic</option>
            <option value="Classic">Classic</option>
            <option value="Kinetic">Kinetic</option>
            <option value="Timeline">Timeline</option>
          </select>
        </SettingsRow>
        <SettingsRow title="Translation language" subtitle="Automatically translates lyrics when set.">
          <div className="flex items-center gap-2">
            <Languages size={14} className="text-[var(--text-muted)]" />
            <select
              value={settings.translation_language}
              onChange={(e) => void setSetting('translation_language', e.target.value)}
              className="rounded-xl border border-[var(--border-alt)] bg-black/40 px-3 py-2 text-[13px] outline-none focus:border-[var(--accent)]/60"
              aria-label="Translation language"
            >
              <option value="">No translation</option>
              {COMMON_TRANSLATION_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>
        </SettingsRow>
        <div className="px-4 py-3.5">
          <div className="mb-2 text-[13.5px] font-medium">Lyrics sources</div>
          <div className="mb-2 text-[12px] text-[var(--text-secondary)]">
            Providers are queried in the app's default priority order; disabled ones are never contacted.
          </div>
          <div className="flex flex-wrap gap-2">
            {OFFERED_LYRICS_SOURCES.map((src) => {
              const on = enabledLyrics.includes(src.key);
              return (
                <button
                  key={src.key}
                  type="button"
                  title={src.detail}
                  onClick={() => toggleLyricsSource(src.key)}
                  className={classNames(
                    'rounded-full px-3 py-1.5 text-[12px] font-medium transition-colors',
                    on ? 'bg-[var(--accent)] text-black' : 'bg-white/6 text-[var(--text-secondary)] hover:bg-white/10 hover:text-white'
                  )}
                >
                  {src.label}
                  {src.wordSynced ? <span className="ml-1 text-[10px] opacity-70">word</span> : null}
                </button>
              );
            })}
          </div>
        </div>
      </SettingsGroup>

      <SettingsGroup title="Local library" icon={<FolderOpen size={13} />}>
        {localFolders.length === 0 ? (
          <SettingsRow title="No local folders" subtitle="Add a folder to index your music files." />
        ) : (
          localFolders.map((f) => (
            <SettingsRow key={f.path} title={f.path} subtitle={`${f.trackCount ?? 0} tracks${f.lastScanAt ? ` · last scanned ${new Date(f.lastScanAt).toLocaleString()}` : ''}`}>
              <button
                type="button"
                onClick={() => void removeFolder(f.path).catch((e) => pushToast(String(e), 'error'))}
                className="rounded-full bg-white/8 px-3 py-1.5 text-[12px] font-medium text-[#ff6b6d] hover:bg-[#ff4d4f]/15"
              >
                Remove
              </button>
            </SettingsRow>
          ))
        )}
        <div className="px-4 py-3">
          <button type="button" onClick={() => void onAddFolder()} className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-white/14">
            <FolderOpen size={14} /> Add local folder
          </button>
        </div>
      </SettingsGroup>

      <SettingsGroup title="Spotify Canvas" icon={<Video size={13} />}>
        <SettingsRow
          title="Spotify account"
          subtitle={
            spotifyStatus?.connected
              ? 'Connected — looping Canvas videos are fetched with your Spotify session.'
              : 'Connect a Spotify account to fetch looping Canvas artwork for tracks.'
          }
        >
          {spotifyStatus?.connected ? (
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-[#2ecc71]/15 px-3 py-1.5 text-[12px] font-medium text-[#7ee2a8]">Connected</span>
              <button
                type="button"
                onClick={() => void onSpotifyDisconnect()}
                className="rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-[#ff6b6d] hover:bg-[#ff4d4f]/15"
              >
                Disconnect
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void onSpotifyConnect()}
              className="rounded-full bg-[var(--accent)] px-4 py-2 text-[12.5px] font-semibold text-black hover:opacity-90"
            >
              Connect Spotify
            </button>
          )}
        </SettingsRow>
        <SettingsRow title="Animated cover art" subtitle="Show Spotify Canvas videos as animated artwork in the full player.">
          <ToggleButton checked={settings.show_canvas} onChange={() => void setSetting('show_canvas', !settings.show_canvas)} />
        </SettingsRow>
        <SettingsRow title="Canvas in lyrics" subtitle="Keep the Canvas video visible while viewing lyrics.">
          <ToggleButton checked={settings.show_canvas_in_lyrics} onChange={() => void setSetting('show_canvas_in_lyrics', !settings.show_canvas_in_lyrics)} />
        </SettingsRow>
        <SettingsRow title="Prioritize video canvas" subtitle="Prefer Spotify Canvas over other animated artwork.">
          <ToggleButton checked={settings.prioritize_spotify_canvas} onChange={() => void setSetting('prioritize_spotify_canvas', !settings.prioritize_spotify_canvas)} />
        </SettingsRow>
        <SettingsRow title="Auto-hide canvas" subtitle="Hide the Canvas video after a few seconds.">
          <ToggleButton checked={settings.spotify_canvas_auto_hide} onChange={() => void setSetting('spotify_canvas_auto_hide', !settings.spotify_canvas_auto_hide)} />
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title="Windows integration" icon={<Monitor size={13} />}>
        <SettingsRow title="Close to tray" subtitle="Closing the window keeps Obsidian Music running in the system tray.">
          <ToggleButton checked={settings.close_to_tray} onChange={() => void setSetting('close_to_tray', !settings.close_to_tray)} />
        </SettingsRow>
        <SettingsRow title="Now playing notifications" subtitle="Shows a Windows notification when the track changes while the window is in the background.">
          <ToggleButton checked={settings.show_os_notifications} onChange={() => void setSetting('show_os_notifications', !settings.show_os_notifications)} />
        </SettingsRow>
        <SettingsRow title="Launch at login" subtitle="Starts Obsidian Music automatically when you sign in to Windows.">
          <ToggleButton
            checked={settings.launch_at_login}
            onChange={() => {
              void api
                .setLaunchAtLogin(!settings.launch_at_login)
                .then(() => setSetting('launch_at_login', !settings.launch_at_login))
                .catch((e) => pushToast(e instanceof Error ? e.message : String(e), 'error'))
            }}
          />
        </SettingsRow>
        <SettingsRow title="Check for updates" subtitle="Looks up the latest release of the upstream Obsidian Music repository on GitHub.">
          <button
            type="button"
            disabled={checkingUpdate}
            onClick={() => void onCheckUpdate()}
            className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-white/14 disabled:opacity-40"
          >
            {checkingUpdate ? 'Checking…' : 'Check now'}
          </button>
        </SettingsRow>
        {updateError ? <div className="px-4 pb-3 text-[12px] text-[#ff8a8c]">{updateError}</div> : null}
        {updateStatus && updateStatus.state !== 'idle' ? (
          <div className="border-t border-[var(--border)] px-4 py-3 text-[12px] text-[var(--text-secondary)]">
            <span className="font-medium text-[var(--text-primary)]">Auto-update:</span> {updateStatus.state}
            {updateStatus.version ? ` · v${updateStatus.version}` : ''}
            {updateStatus.percent != null ? ` · ${updateStatus.percent}%` : ''}
            {updateStatus.message ? ` · ${updateStatus.message}` : ''}
            {updateStatus.state === 'downloaded' ? (
              <button
                type="button"
                onClick={() => void installUpdate()}
                className="ml-3 rounded-full bg-[var(--accent)] px-3.5 py-1.5 text-[12px] font-semibold text-black hover:opacity-90"
              >
                Restart &amp; install
              </button>
            ) : null}
          </div>
        ) : null}
        {updateResult ? (
          <div className="border-t border-[var(--border)] px-4 py-3 text-[12.5px]">
            <div className="font-semibold text-[var(--text-primary)]">{updateResult.name || updateResult.tagName}</div>
            <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">Published {new Date(updateResult.publishedAt).toLocaleDateString()}</div>
            <div className="mt-2 max-h-[160px] overflow-y-auto whitespace-pre-wrap text-[12px] leading-relaxed text-[var(--text-secondary)]">{updateResult.body}</div>
            <button
              type="button"
              onClick={() => void api.openExternal(updateResult.htmlUrl)}
              className="mt-2 rounded-full bg-white/8 px-3.5 py-1.5 text-[12px] font-semibold text-white hover:bg-white/14"
            >
              Open release page
            </button>
          </div>
        ) : null}
      </SettingsGroup>

      <SettingsGroup title="Your data" icon={<Download size={13} />}>
        <SettingsRow title="Export data (JSON)" subtitle="Backup listening history, search history, home shelves and playlists (Android-compatible format).">
          <button type="button" onClick={() => void onExport()} className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-white/14">
            <Save size={14} /> Export
          </button>
        </SettingsRow>
        <SettingsRow title="Import data (JSON)" subtitle="Restore a backup exported from this app or from Obsidian Music on Android.">
          <button type="button" onClick={() => void onImport()} className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-white/14">
            <Upload size={14} /> Import
          </button>
        </SettingsRow>
        <SettingsRow title="Settings &amp; database location" subtitle={info.userDataPath}>
          <span className="text-[11.5px] text-[var(--text-muted)]">SQLite + JSON</span>
        </SettingsRow>
        <SettingsRow title="Database file" subtitle={info.dbPath} />
        <SettingsRow title="Stream proxy" subtitle={`Local only · 127.0.0.1:${info.streamProxyPort}`} />
        {stats ? (
          <SettingsRow
            title="Library contents"
            subtitle={`${stats.localTracks} local tracks · ${stats.playlists} playlists · ${stats.playlistTracks} playlist entries · ${stats.downloads} downloads · ${stats.history} history entries · ${stats.lyricsCache} cached lyrics`}
          />
        ) : null}
      </SettingsGroup>

      <SettingsGroup title="Shortcuts" icon={<SlidersHorizontal size={13} />}>
        <SettingsRow title="Equalizer" subtitle="15-band EQ, presets, 8D audio, reverb, spatial audio.">
          <span className="text-[11.5px] text-[var(--text-muted)]">Use the Equalizer tab</span>
        </SettingsRow>
        <SettingsRow title="Sources" subtitle="YouTube Music, Native Lossless (Monochrome), JioSaavn and your Addon servers.">
          <span className="text-[11.5px] text-[var(--text-muted)]">Use the Sources tab</span>
        </SettingsRow>
      </SettingsGroup>

      <StorageManager />

      <SettingsGroup title="Danger zone" icon={<RotateCcw size={13} />}>
        <SettingsRow title="Reset all settings" subtitle="Restores every setting to its default value. Library data is kept.">
          <button type="button" onClick={() => void onReset()} className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-[#ff6b6d] hover:bg-[#ff4d4f]/15">
            <RotateCcw size={14} /> Reset
          </button>
        </SettingsRow>
      </SettingsGroup>

      <section className="card p-5 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
        <div className="mb-1 text-[13.5px] font-semibold text-[var(--text-primary)]">About</div>
        Obsidian Music for Windows is a personal desktop port of{' '}
        <button type="button" className="font-medium text-[var(--accent)] hover:underline" onClick={() => void api.openExternal('https://github.com/Varun7009/Obsidian-Music')}>
          Varun7009/Obsidian-Music
        </button>{' '}
        (GPL-3.0). It is not affiliated with YouTube, Google, Spotify or any streaming service. Media is streamed from public APIs you configure and fetched for personal use only.
        <div className="mt-2 text-[11.5px] text-[var(--text-muted)]">{formatBytes(0)}</div>
      </section>
    </div>
  );
}
