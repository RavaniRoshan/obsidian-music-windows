import { useCallback, useEffect, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  CircleAlert,
  CircleCheck,
  CircleX,
  Gem,
  KeyRound,
  Link2,
  LoaderCircle,
  Music2,
  Plus,
  RefreshCw,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2,
  Video,
  type LucideIcon
} from 'lucide-react'
import type { SourceConfig } from '@shared/types'
import type { IdentifiedAddon, MonochromeSessionStatus, SourceHealthResult } from '@shared/sources'
import { SOURCE_KIND_DETAILS, SOURCE_KIND_LABELS } from '@shared/sources'
import { api } from '../api/obsidian'
import { useAppStore } from '../stores/appStore'
import { classNames } from '../lib/format'
import { Modal } from '../components/ui'
import { EVENTS } from '@shared/ipc'

const KIND_ICONS: Record<SourceConfig['kind'], LucideIcon> = {
  addon: Server,
  monochrome: Gem,
  jiosaavn: Music2,
  youtube: Video
}

const QUALITY_OPTIONS: { value: 'LOW' | 'MEDIUM' | 'HIGH' | 'LOSSLESS' | 'MONOCHROME_LOSSLESS'; label: string; detail: string }[] = [
  { value: 'LOW', label: 'Low', detail: '~64 kbps · YouTube only' },
  { value: 'MEDIUM', label: 'Medium', detail: '~171 kbps Opus · YouTube only' },
  { value: 'HIGH', label: 'High', detail: 'JioSaavn 320kbps + YouTube' },
  { value: 'LOSSLESS', label: 'Lossless', detail: 'Your addons + JioSaavn, YouTube fallback' },
  { value: 'MONOCHROME_LOSSLESS', label: 'Native Lossless', detail: 'Monochrome Hi-Res/Lossless FLAC, all sources' }
]

const FOCUS_OPTIONS: { value: string; label: string }[] = [
  { value: 'HI_RES_LOSSLESS', label: 'Hi-Res Lossless (24-bit / up to 192 kHz)' },
  { value: 'LOSSLESS', label: 'Lossless (CD, 16-bit / 44.1 kHz)' },
  { value: 'DOLBY_ATMOS', label: 'Dolby Atmos (E-AC-3 JOC)' },
  { value: 'HIGH', label: 'High (AAC 320)' },
  { value: 'LOW', label: 'Low Data (AAC 96)' }
]

interface HealthState {
  loading: boolean
  result?: SourceHealthResult
}

export function SourcesPage() {
  const settings = useAppStore((s) => s.settings)
  const setSetting = useAppStore((s) => s.setSetting)
  const pushToast = useAppStore((s) => s.pushToast)

  const [configs, setConfigs] = useState<SourceConfig[]>([])
  const [monochrome, setMonochrome] = useState<MonochromeSessionStatus | null>(null)
  const [health, setHealth] = useState<Record<string, HealthState>>({})
  const [loading, setLoading] = useState(true)

  const [identifyUrl, setIdentifyUrl] = useState('')
  const [identifyLabel, setIdentifyLabel] = useState('')
  const [identified, setIdentified] = useState<IdentifiedAddon | null>(null)
  const [identifying, setIdentifying] = useState(false)
  const [identifyError, setIdentifyError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [verifying, setVerifying] = useState(false)
  const [removeTarget, setRemoveTarget] = useState<SourceConfig | null>(null)

  const quality = settings?.audio_quality_wifi ?? 'LOSSLESS'
  const focusQuality = settings?.monochrome_focus_quality ?? 'HI_RES_LOSSLESS'

  const checkHealth = useCallback(async (config: SourceConfig): Promise<void> => {
    setHealth((prev) => ({ ...prev, [config.id]: { loading: true, result: prev[config.id]?.result } }))
    try {
      const result = await api.sources.health(config)
      setHealth((prev) => ({ ...prev, [config.id]: { loading: false, result } }))
    } catch (error) {
      setHealth((prev) => ({
        ...prev,
        [config.id]: { loading: false, result: { ok: false, detail: error instanceof Error ? error.message : String(error) } }
      }))
    }
  }, [])

  const reload = useCallback(async (): Promise<void> => {
    try {
      const snapshot = await api.sources.list()
      setConfigs(snapshot.configs)
      setMonochrome(snapshot.monochrome)
      setLoading(false)
      for (const cfg of snapshot.configs) {
        if (cfg.enabled) void checkHealth(cfg)
      }
    } catch (error) {
      setLoading(false)
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    }
  }, [checkHealth, pushToast])

  useEffect(() => {
    void reload()
  }, [reload])

  useEffect(() => {
    const off = api.events.on(EVENTS.settingsChanged, () => {
      void reload()
    })
    return off
  }, [reload])

  const onToggle = async (config: SourceConfig, enabled: boolean): Promise<void> => {
    setBusyId(config.id)
    try {
      await api.sources.toggle(config.id, enabled)
      await reload()
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    } finally {
      setBusyId(null)
    }
  }

  const onMove = async (config: SourceConfig, direction: -1 | 1): Promise<void> => {
    const addons = configs.filter((c) => c.kind === 'addon')
    const idx = addons.findIndex((c) => c.id === config.id)
    const target = idx + direction
    if (idx < 0 || target < 0 || target >= addons.length) return
    const ids = addons.map((c) => c.id)
    ;[ids[idx], ids[target]] = [ids[target], ids[idx]]
    try {
      await api.sources.reorder(ids)
      await reload()
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  const onRemove = async (): Promise<void> => {
    if (!removeTarget) return
    setBusyId(removeTarget.id)
    try {
      await api.sources.remove(removeTarget.id)
      setRemoveTarget(null)
      pushToast('Source removed')
      await reload()
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    } finally {
      setBusyId(null)
    }
  }

  const onIdentify = async (): Promise<void> => {
    const url = identifyUrl.trim()
    if (!url) return
    setIdentifying(true)
    setIdentifyError(null)
    setIdentified(null)
    try {
      const res = await api.sources.identify(url)
      setIdentified(res)
      if (!identifyLabel.trim()) setIdentifyLabel(res.manifest.name || '')
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      setIdentifyError(msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
    } finally {
      setIdentifying(false)
    }
  }

  const onAddIdentified = async (): Promise<void> => {
    try {
      setAdding(true)
      await api.sources.add(identifyUrl.trim(), identifyLabel.trim() || undefined)
      pushToast('Source added', 'success')
      setIdentified(null)
      setIdentifyUrl('')
      setIdentifyLabel('')
      await reload()
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    } finally {
      setAdding(false)
    }
  }

  const onVerifyMonochrome = async (interactive: boolean): Promise<void> => {
    setVerifying(true)
    try {
      let status = await api.monochrome.verify(interactive)
      if (!interactive && status.status === 'INTERACTIVE_REQUIRED') {
        // The hidden check needs a click: show the verification window right away.
        pushToast('Verification needs your interaction — please complete the check in the window', 'info')
        status = await api.monochrome.verify(true)
      }
      setMonochrome(status)
      if (status.hasSession) pushToast('Native Lossless session verified', 'success')
      else if (status.status === 'INTERACTIVE_REQUIRED') pushToast('Verification needs your interaction', 'info')
      else pushToast(status.lastError ?? 'Verification failed', 'error')
      await reload()
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error')
    } finally {
      setVerifying(false)
    }
  }

  const addonIndex = (id: string): number => configs.filter((c) => c.kind === 'addon').findIndex((c) => c.id === id)

  if (loading) {
    return <div className="flex h-full items-center justify-center text-[13px] text-[var(--text-muted)]">Loading sources…</div>
  }

  return (
    <div className="mx-auto flex w-full max-w-[1040px] flex-col gap-6 px-8 py-8">
      <div>
        <h1 className="text-[28px] font-bold" style={{ fontFamily: 'var(--font-display)' }}>
          Sources
        </h1>
        <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-[var(--text-secondary)]">
          Quality order: <span className="text-[var(--text-primary)]">Addon → Native Lossless → JioSaavn → YouTube Music</span>. Higher-ranked sources
          are tried first when you play a song; YouTube Music is always available as the catalogue and final fallback.
        </p>
      </div>

      {/* Playback quality */}
      <section className="card p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="text-[13.5px] font-semibold">Playback quality</div>
          <span className="text-[11.5px] text-[var(--text-muted)]">{QUALITY_OPTIONS.find((q) => q.value === quality)?.detail}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {QUALITY_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => void setSetting('audio_quality_wifi', opt.value).catch((e) => pushToast(String(e), 'error'))}
              className={classNames(
                'rounded-full px-4 py-1.5 text-[12.5px] font-semibold transition-colors',
                quality === opt.value ? 'bg-[var(--accent)] text-black' : 'bg-white/6 text-[var(--text-secondary)] hover:bg-white/10 hover:text-white'
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </section>

      {/* Active sources */}
      <section className="flex flex-col gap-3">
        {configs.map((cfg, i) => {
          const Icon = KIND_ICONS[cfg.kind]
          const h = health[cfg.id]
          const isAddon = cfg.kind === 'addon'
          return (
            <div key={cfg.id} className="card overflow-hidden">
              <div className="flex items-start gap-4 p-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent)]/12 text-[var(--accent)]">
                  <Icon size={21} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold text-[var(--text-muted)]">#{i + 1}</span>
                    <span className="text-[15px] font-semibold">{cfg.label || SOURCE_KIND_LABELS[cfg.kind]}</span>
                    <span className="rounded-full bg-white/6 px-2 py-0.5 text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
                      {SOURCE_KIND_LABELS[cfg.kind]}
                    </span>
                    {cfg.supportsLossless ? (
                      <span className="rounded-full bg-[var(--accent)]/15 px-2 py-0.5 text-[10.5px] text-[var(--accent-light)]">Lossless</span>
                    ) : null}
                    {cfg.supportsHiRes ? (
                      <span className="rounded-full bg-[var(--accent)]/15 px-2 py-0.5 text-[10.5px] text-[var(--accent-light)]">Hi-Res</span>
                    ) : null}
                    {cfg.supportsDolbyAtmos ? (
                      <span className="rounded-full bg-[var(--accent)]/15 px-2 py-0.5 text-[10.5px] text-[var(--accent-light)]">Atmos</span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">{SOURCE_KIND_DETAILS[cfg.kind]}</p>
                  {isAddon ? <div className="mt-1 truncate text-[11.5px] text-[var(--text-muted)]">{cfg.baseUrl}</div> : null}
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px]">
                    {h?.loading ? (
                      <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
                        <LoaderCircle size={13} className="animate-spin" /> Checking…
                      </span>
                    ) : h?.result ? (
                      h.result.ok ? (
                        <span className="inline-flex items-center gap-1.5 text-[#7ee2a8]">
                          <CircleCheck size={13} /> {h.result.detail ?? 'Online'}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-[#ff8a8c]">
                          <CircleX size={13} /> {h.result.detail ?? 'Unavailable'}
                        </span>
                      )
                    ) : (
                      <span className="text-[var(--text-muted)]">{cfg.enabled ? 'Not checked yet' : 'Disabled'}</span>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 flex-col items-end gap-2">
                  {cfg.kind !== 'youtube' ? (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={cfg.enabled}
                      disabled={busyId === cfg.id}
                      title={cfg.enabled ? 'Disable source' : 'Enable source'}
                      onClick={() => void onToggle(cfg, !cfg.enabled)}
                      className={classNames(
                        'relative inline-flex h-6 w-11 items-center rounded-full transition-colors',
                        cfg.enabled ? 'bg-[var(--accent)]' : 'bg-white/12'
                      )}
                    >
                      <span className={classNames('inline-block h-5 w-5 rounded-full bg-white shadow transition-transform', cfg.enabled ? 'translate-x-[22px]' : 'translate-x-[2px]')} />
                    </button>
                  ) : (
                    <span className="rounded-full bg-white/6 px-3 py-1 text-[11px] font-medium text-[var(--text-secondary)]">Always on</span>
                  )}
                  <div className="flex items-center gap-1">
                    {isAddon ? (
                      <>
                        <button
                          type="button"
                          title="Move up"
                          disabled={addonIndex(cfg.id) <= 0}
                          onClick={() => void onMove(cfg, -1)}
                          className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-white/8 hover:text-white disabled:opacity-30"
                        >
                          <ArrowUp size={14} />
                        </button>
                        <button
                          type="button"
                          title="Move down"
                          disabled={addonIndex(cfg.id) >= configs.filter((c) => c.kind === 'addon').length - 1}
                          onClick={() => void onMove(cfg, 1)}
                          className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-white/8 hover:text-white disabled:opacity-30"
                        >
                          <ArrowDown size={14} />
                        </button>
                      </>
                    ) : null}
                    <button
                      type="button"
                      title="Check health"
                      onClick={() => void checkHealth(cfg)}
                      className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-white/8 hover:text-white"
                    >
                      <RefreshCw size={13} className={h?.loading ? 'animate-spin' : ''} />
                    </button>
                    {isAddon ? (
                      <button
                        type="button"
                        title="Remove source"
                        onClick={() => setRemoveTarget(cfg)}
                        className="flex h-7 w-7 items-center justify-center rounded-full text-[#ff8a8c] hover:bg-[#ff4d4f]/15"
                      >
                        <Trash2 size={14} />
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>

              {/* Monochrome session panel */}
              {cfg.kind === 'monochrome' ? (
                <div className="border-t border-[var(--border)] bg-black/20 px-4 py-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-[12.5px]">
                      <KeyRound size={14} className="text-[var(--accent)]" />
                      <span className="font-medium">Session</span>
                      {monochrome?.hasSession ? (
                        <span className="inline-flex items-center gap-1.5 text-[#7ee2a8]">
                          <ShieldCheck size={13} /> Verified
                          {monochrome.expiresAtSec ? <span className="text-[var(--text-muted)]">· expires {new Date(monochrome.expiresAtSec * 1000).toLocaleString()}</span> : null}
                        </span>
                      ) : monochrome?.status === 'VERIFYING' ? (
                        <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                          <LoaderCircle size={13} className="animate-spin" /> Verifying…
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-[#ff8a8c]">
                          <CircleAlert size={13} /> {monochrome?.lastError ?? 'No session'}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={verifying}
                        onClick={() => void onVerifyMonochrome(false)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-white/14 disabled:opacity-40"
                      >
                        {verifying ? <LoaderCircle size={13} className="animate-spin" /> : <Sparkles size={13} />} Verify session
                      </button>
                      <button
                        type="button"
                        disabled={verifying}
                        onClick={() => void onVerifyMonochrome(true)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-1.5 text-[12px] font-semibold text-black hover:opacity-90 disabled:opacity-40"
                      >
                        Verify in window
                      </button>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <span className="text-[12px] text-[var(--text-secondary)]">Focus quality</span>
                    <select
                      value={focusQuality}
                      onChange={(e) => void setSetting('monochrome_focus_quality', e.target.value).catch((err) => pushToast(String(err), 'error'))}
                      className="rounded-xl border border-[var(--border-alt)] bg-black/40 px-3 py-1.5 text-[12.5px] outline-none focus:border-[var(--accent)]/60"
                    >
                      {FOCUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <span className="text-[11.5px] text-[var(--text-muted)]">
                      Enabled only when playback quality is “Native Lossless”.
                    </span>
                  </div>
                </div>
              ) : null}
            </div>
          )
        })}
      </section>

      {/* Add addon source */}
      <section className="card p-4">
        <div className="mb-3 flex items-center gap-2 text-[13.5px] font-semibold">
          <Plus size={16} className="text-[var(--accent)]" /> Add an addon source
        </div>
        <p className="mb-3 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
          Paste the URL of a REST addon (with <span className="text-[var(--text-primary)]">manifest.json</span>), an OpenSubsonic server, or a Jellyfin server.
          The URL is probed to identify the protocol and capabilities.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex min-w-[320px] flex-1 items-center gap-2 rounded-xl border border-[var(--border-alt)] bg-black/35 px-3.5 py-2.5 focus-within:border-[var(--accent)]/60">
            <Link2 size={15} className="text-[var(--text-muted)]" />
            <input
              type="text"
              value={identifyUrl}
              onChange={(e) => setIdentifyUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void onIdentify()
              }}
              placeholder="https://your-addon.example.com"
              className="flex-1 bg-transparent text-[13px] outline-none placeholder:text-[var(--text-muted)]"
            />
          </div>
          <input
            type="text"
            value={identifyLabel}
            onChange={(e) => setIdentifyLabel(e.target.value)}
            placeholder="Label (optional)"
            className="w-[190px] rounded-xl border border-[var(--border-alt)] bg-black/35 px-3.5 py-2.5 text-[13px] outline-none placeholder:text-[var(--text-muted)] focus:border-[var(--accent)]/60"
          />
          <button
            type="button"
            disabled={identifying || !identifyUrl.trim()}
            onClick={() => void onIdentify()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/8 px-5 py-2.5 text-[13px] font-semibold text-white hover:bg-white/14 disabled:opacity-40"
          >
            {identifying ? <LoaderCircle size={14} className="animate-spin" /> : <RefreshCw size={14} />} Identify
          </button>
        </div>

        {identifyError ? (
          <div className="mt-3 rounded-xl border border-[#ff4d4f]/40 bg-[#ff4d4f]/8 px-4 py-3 text-[12.5px] text-[#ff8a8c]">{identifyError}</div>
        ) : null}

        {identified ? (
          <div className="mt-4 rounded-2xl border border-[var(--accent)]/30 bg-[var(--accent)]/6 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[14px] font-semibold">{identified.manifest.name || identified.manifest.id || 'Addon server'}</span>
              {identified.manifest.version ? (
                <span className="rounded-full bg-white/8 px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">v{identified.manifest.version}</span>
              ) : null}
              <span className="rounded-full bg-white/8 px-2 py-0.5 text-[11px] uppercase tracking-wide text-[var(--text-secondary)]">{identified.manifest.protocol}</span>
              {identified.manifest.capabilitiesLossless ? (
                <span className="rounded-full bg-[var(--accent)]/20 px-2 py-0.5 text-[11px] text-[var(--accent-light)]">Lossless</span>
              ) : null}
              {identified.manifest.capabilitiesHiRes ? (
                <span className="rounded-full bg-[var(--accent)]/20 px-2 py-0.5 text-[11px] text-[var(--accent-light)]">Hi-Res</span>
              ) : null}
              {identified.manifest.capabilitiesDolbyAtmos ? (
                <span className="rounded-full bg-[var(--accent)]/20 px-2 py-0.5 text-[11px] text-[var(--accent-light)]">Dolby Atmos</span>
              ) : null}
            </div>
            <div className="mt-1 break-all text-[11.5px] text-[var(--text-muted)]">{identified.baseUrl}</div>
            {identified.manifest.resources.length > 0 ? (
              <div className="mt-1 text-[11.5px] text-[var(--text-muted)]">Resources: {identified.manifest.resources.join(', ')}</div>
            ) : null}
            {identified.manifest.settings.length > 0 ? (
              <div className="mt-2 text-[11.5px] text-[var(--text-muted)]">
                Settings: {identified.manifest.settings.map((s) => `${s.key}${s.options.length ? ` [${s.options.join('/')}]` : ''}`).join(', ')}
              </div>
            ) : null}
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                disabled={adding}
                onClick={() => void onAddIdentified()}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-1.5 text-[12.5px] font-semibold text-black disabled:opacity-40"
              >
                {adding ? <LoaderCircle size={13} className="animate-spin" /> : <Plus size={13} />} Add source
              </button>
              <button
                type="button"
                onClick={() => {
                  setIdentified(null)
                  setIdentifyError(null)
                }}
                className="rounded-full bg-white/8 px-4 py-1.5 text-[12.5px] font-semibold text-white hover:bg-white/14"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : null}
      </section>

      <Modal
        open={removeTarget != null}
        title="Remove source?"
        onClose={() => setRemoveTarget(null)}
        footer={
          <>
            <button type="button" onClick={() => setRemoveTarget(null)} className="rounded-full bg-white/8 px-4 py-2 text-[13px]">
              Cancel
            </button>
            <button type="button" onClick={() => void onRemove()} className="rounded-full bg-[#ff4d4f] px-4 py-2 text-[13px] font-semibold text-white">
              Remove
            </button>
          </>
        }
      >
        <p className="text-[13.5px] text-[var(--text-secondary)]">
          “{removeTarget?.label || removeTarget?.baseUrl}” will be removed. Playlists and downloads are kept.
        </p>
      </Modal>
    </div>
  )
}
