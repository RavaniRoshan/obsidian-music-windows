import { useState } from 'react';
import { CircleAlert, Plus, RotateCcw, Save, SlidersHorizontal, Sparkles, Trash2, Waves, Wind } from 'lucide-react';
import type { SettingsMap } from '@shared/settings';
import { useAppStore } from '../stores/appStore';
import { classNames } from '../lib/format';
import { Modal } from '../components/ui';
import {
  BUILT_IN_EQ_PRESETS,
  EQ_BAND_COUNT,
  EQ_BAND_FREQUENCIES,
  EQ_BAND_LABELS,
  EQ_MAX_DB,
  EQ_MIN_DB,
  REVERB_PRESET_ORDER,
  REVERB_PRESETS,
  SPATIAL8D,
  SURROUND_MODES,
  normalizeSurroundMode,
  type EqPreset,
  type ReverbPresetKey
} from '../audio/dspPresets';

function ToggleRow({
  title,
  subtitle,
  checked,
  onChange,
  disabled
}: {
  title: string;
  subtitle?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-[var(--border)] px-4 py-3 last:border-b-0">
      <div className="min-w-0">
        <div className="text-[13.5px] font-medium">{title}</div>
        {subtitle ? <div className="mt-0.5 text-[12px] leading-snug text-[var(--text-secondary)]">{subtitle}</div> : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={title}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={classNames(
          'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors',
          checked ? 'bg-[var(--accent)]' : 'bg-white/12',
          disabled && 'opacity-40 cursor-not-allowed'
        )}
      >
        <span className={classNames('inline-block h-5 w-5 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-[22px]' : 'translate-x-[2px]')} />
      </button>
    </div>
  );
}

function SliderRow({
  label,
  value,
  min,
  max,
  step,
  onChange,
  format,
  disabled
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  disabled?: boolean;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="flex items-center gap-3 px-4 py-2">
      <span className="w-[150px] shrink-0 text-[12.5px] text-[var(--text-secondary)]">{label}</span>
      <input
        type="range"
        className="obsidian-range flex-1"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ background: `linear-gradient(to right, var(--accent) ${pct}%, rgba(255,255,255,0.14) ${pct}%)` }}
        aria-label={label}
      />
      <span className="w-[64px] shrink-0 text-right text-[12px] tabular-nums text-[var(--text-secondary)]">{format ? format(value) : value.toFixed(2)}</span>
    </div>
  );
}

export function EqualizerPage() {
  const settings = useAppStore((s) => s.settings);
  const setSetting = useAppStore((s) => s.setSetting);
  const pushToast = useAppStore((s) => s.pushToast);
  const [saveOpen, setSaveOpen] = useState(false);
  const [presetName, setPresetName] = useState('');

  if (!settings) {
    return <div className="flex h-full items-center justify-center text-[13px] text-[var(--text-muted)]">Loading equalizer…</div>;
  }

  const bitPerfect = settings.bit_perfect_mode;
  const bandGains = settings.band_gains;
  const customPresets: EqPreset[] = settings.saved_custom_presets ?? [];
  const reverbPreset = settings.audio_reverb_preset ?? 'ROOM';

  const apply = (key: keyof SettingsMap, value: unknown): void => {
    void setSetting(key, value).catch((e) => pushToast(e instanceof Error ? e.message : String(e), 'error'));
  };

  const onBandChange = (index: number, gain: number): void => {
    const next = Array.from({ length: EQ_BAND_COUNT }, (_, i) => (i === index ? gain : bandGains[i] ?? 0));
    apply('band_gains', next);
    if (settings.selected_preset !== 'Custom') apply('selected_preset', 'Custom');
  };

  const onSelectPreset = (preset: EqPreset): void => {
    apply('band_gains', preset.gains);
    apply('selected_preset', preset.name);
    if (!settings.master_enabled) apply('master_enabled', true);
  };

  const onSavePreset = (): void => {
    const name = presetName.trim();
    if (!name) return;
    const existingIdx = customPresets.findIndex((p) => p.name.toLowerCase() === name.toLowerCase());
    const next = [...customPresets];
    const preset: EqPreset = { name, gains: bandGains.slice() };
    if (existingIdx >= 0) next[existingIdx] = preset;
    else next.push(preset);
    apply('saved_custom_presets', next);
    apply('selected_preset', name);
    setPresetName('');
    setSaveOpen(false);
    pushToast(`Saved preset "${name}"`, 'success');
  };

  const onDeletePreset = (name: string): void => {
    apply('saved_custom_presets', customPresets.filter((p) => p.name !== name));
    if (settings.selected_preset === name) apply('selected_preset', 'Flat');
  };

  const onResetAll = (): void => {
    apply('band_gains', new Array(EQ_BAND_COUNT).fill(0));
    apply('selected_preset', 'Flat');
    apply('pre_gain', 0);
    apply('post_gain', 0);
    apply('analog_bass_enabled', false);
    apply('audio_8d_enabled', false);
    apply('audio_reverb_enabled', false);
    apply('spatial_audio_enabled', false);
    apply('crossfeed_enabled', false);
    apply('harmonic_exciter_enabled', false);
    apply('audio_reverb_preset', 'ROOM');
    apply('audio_reverb_room', REVERB_PRESETS.ROOM.roomSize);
    apply('audio_reverb_damping', REVERB_PRESETS.ROOM.damping);
    apply('audio_reverb_mix', REVERB_PRESETS.ROOM.mix);
    apply('audio_8d_speed_hz', SPATIAL8D.DEFAULT_SPEED_HZ);
    apply('audio_8d_depth', SPATIAL8D.DEFAULT_DEPTH);
    pushToast('Equalizer reset');
  };

  const onSelectReverbPreset = (key: ReverbPresetKey): void => {
    const def = REVERB_PRESETS[key];
    apply('audio_reverb_preset', key);
    apply('audio_reverb_room', def.roomSize);
    apply('audio_reverb_damping', def.damping);
    apply('audio_reverb_mix', def.mix);
  };

  const allPresets: EqPreset[] = [...BUILT_IN_EQ_PRESETS, ...customPresets];
  const effectsDisabled = bitPerfect;

  return (
    <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-6 px-8 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold" style={{ fontFamily: 'var(--font-display)' }}>
            Equalizer
          </h1>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)]">15-band equalizer, presets, bass, 8D audio, reverb and spatial audio — real-time Web Audio processing.</p>
        </div>
        <button
          type="button"
          onClick={onResetAll}
          className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-white/14"
        >
          <RotateCcw size={14} /> Reset all
        </button>
      </div>

      {/* Master toggle */}
      <section className="card overflow-hidden">
        <ToggleRow
          title="Equalizer"
          subtitle="Master switch for the 15-band EQ and the effects below."
          checked={settings.master_enabled}
          disabled={bitPerfect}
          onChange={(v) => apply('master_enabled', v)}
        />
        {bitPerfect ? (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[#ffb020]/8 px-4 py-3 text-[12.5px] text-[#ffd08a]">
            <span className="inline-flex items-center gap-2">
              <CircleAlert size={14} /> Bit-Perfect mode is on: the equalizer and effects are bypassed (unity gain).
            </span>
            <button
              type="button"
              onClick={() => apply('bit_perfect_mode', false)}
              className="rounded-full bg-white/10 px-3.5 py-1.5 text-[12px] font-semibold text-white hover:bg-white/16"
            >
              Disable Bit-Perfect mode
            </button>
          </div>
        ) : null}
      </section>

      {/* Presets */}
      <section className="card p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-[13.5px] font-semibold">
            <SlidersHorizontal size={15} className="text-[var(--accent)]" /> Presets
          </div>
          <button
            type="button"
            onClick={() => setSaveOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-3.5 py-1.5 text-[12px] font-semibold text-white hover:bg-white/14 disabled:opacity-40"
          >
            <Save size={13} /> Save current as preset
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          {allPresets.map((preset) => {
            const isCustom = customPresets.some((c) => c.name === preset.name);
            const active = settings.selected_preset === preset.name;
            return (
              <span key={preset.name} className="inline-flex items-center">
                <button
                  type="button"
                  onClick={() => onSelectPreset(preset)}
                  className={classNames(
                    'rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors',
                    active ? 'bg-[var(--accent)] text-black' : 'bg-white/6 text-[var(--text-secondary)] hover:bg-white/10 hover:text-white'
                  )}
                >
                  {preset.name}
                </button>
                {isCustom ? (
                  <button
                    type="button"
                    title={`Delete preset ${preset.name}`}
                    onClick={() => onDeletePreset(preset.name)}
                    className="ml-0.5 flex h-6 w-6 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-white/8 hover:text-[#ff6b6d]"
                  >
                    <Trash2 size={12} />
                  </button>
                ) : null}
              </span>
            );
          })}
        </div>
      </section>

      {/* 15-band EQ */}
      <section className="card p-4">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2 text-[13.5px] font-semibold">
            <Waves size={15} className="text-[var(--accent)]" /> Frequency bands (15-band)
          </div>
          <button
            type="button"
            onClick={() => {
              apply('band_gains', new Array(EQ_BAND_COUNT).fill(0));
              apply('selected_preset', 'Flat');
            }}
            className="text-[12px] font-medium text-[var(--accent)] hover:underline"
          >
            Reset
          </button>
        </div>
        <div className="flex items-stretch justify-between gap-1 overflow-x-auto px-1 pb-1">
          {EQ_BAND_FREQUENCIES.map((freq, i) => {
            const gain = bandGains[i] ?? 0;
            const pct = ((gain - EQ_MIN_DB) / (EQ_MAX_DB - EQ_MIN_DB)) * 100;
            return (
              <div key={freq} className="flex min-w-[54px] flex-1 flex-col items-center gap-2">
                <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">{gain > 0 ? `+${gain.toFixed(1)}` : gain.toFixed(1)}</span>
                <input
                  type="range"
                  min={EQ_MIN_DB}
                  max={EQ_MAX_DB}
                  step={0.5}
                  value={gain}
                  disabled={bitPerfect}
                  onChange={(e) => onBandChange(i, Number(e.target.value))}
                  onDoubleClick={() => onBandChange(i, 0)}
                  aria-label={`Band ${EQ_BAND_LABELS[i]} Hz`}
                  className="h-[130px] w-[18px] cursor-pointer appearance-none rounded-full disabled:opacity-40"
                  style={{
                    writingMode: 'vertical-lr',
                    direction: 'rtl',
                    background: `linear-gradient(to top, var(--accent) ${pct}%, rgba(255,255,255,0.14) ${pct}%)`
                  }}
                />
                <span className="text-[11px] font-medium text-[var(--text-muted)]">{EQ_BAND_LABELS[i]}</span>
              </div>
            );
          })}
        </div>
        <div className="mt-2 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
          <span>{EQ_MIN_DB} dB</span>
          <span>Double-click a band to reset it to 0 dB</span>
          <span>+{EQ_MAX_DB} dB</span>
        </div>
      </section>

      {/* Effects */}
      <section className="card overflow-hidden">
        <div className="flex items-center gap-2 border-b border-[var(--border)] bg-white/[0.02] px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
          <Sparkles size={13} /> Audio effects
        </div>
        <ToggleRow title="Bass Boost" subtitle="Low-shelf boost mapped from the Analog Bass drive." checked={settings.analog_bass_enabled} disabled={effectsDisabled} onChange={(v) => apply('analog_bass_enabled', v)} />
        {settings.analog_bass_enabled && !effectsDisabled ? (
          <SliderRow label="Bass intensity" value={settings.analog_bass_drive} min={0} max={1} step={0.01} onChange={(v) => apply('analog_bass_drive', v)} format={(v) => `${Math.round(v * 100)}%`} />
        ) : null}

        <ToggleRow title="8D Audio" subtitle="Rotates the stereo field around your head." checked={settings.audio_8d_enabled} disabled={effectsDisabled} onChange={(v) => apply('audio_8d_enabled', v)} />
        {settings.audio_8d_enabled && !effectsDisabled ? (
          <>
            <SliderRow label="Rotation speed" value={settings.audio_8d_speed_hz} min={SPATIAL8D.MIN_SPEED_HZ} max={SPATIAL8D.MAX_SPEED_HZ} step={0.005} onChange={(v) => apply('audio_8d_speed_hz', v)} format={(v) => `${v.toFixed(3)} Hz`} />
            <SliderRow label="Depth" value={settings.audio_8d_depth} min={SPATIAL8D.MIN_DEPTH} max={SPATIAL8D.MAX_DEPTH} step={0.01} onChange={(v) => apply('audio_8d_depth', v)} format={(v) => `${Math.round(v * 100)}%`} />
          </>
        ) : null}

        <ToggleRow title="Reverb" subtitle="Stereo room reverb (convolution with a generated impulse response)." checked={settings.audio_reverb_enabled} disabled={effectsDisabled} onChange={(v) => apply('audio_reverb_enabled', v)} />
        {settings.audio_reverb_enabled && !effectsDisabled ? (
          <>
            <div className="flex flex-wrap items-center gap-2 px-4 py-2.5">
              <span className="w-[150px] text-[12.5px] text-[var(--text-secondary)]">Preset</span>
              {REVERB_PRESET_ORDER.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => onSelectReverbPreset(key)}
                  className={classNames(
                    'rounded-full px-3 py-1 text-[12px] font-semibold transition-colors',
                    reverbPreset === key ? 'bg-[var(--accent)] text-black' : 'bg-white/6 text-[var(--text-secondary)] hover:bg-white/10 hover:text-white'
                  )}
                >
                  {REVERB_PRESETS[key].label}
                </button>
              ))}
            </div>
            <SliderRow label="Room size" value={settings.audio_reverb_room} min={SPATIAL8D.MIN_ROOM} max={SPATIAL8D.MAX_ROOM} step={0.01} onChange={(v) => { apply('audio_reverb_room', v); if (settings.audio_reverb_preset !== 'CUSTOM') apply('audio_reverb_preset', 'CUSTOM') }} format={(v) => `${Math.round(v * 100)}%`} />
            <SliderRow label="Damping" value={settings.audio_reverb_damping} min={SPATIAL8D.MIN_DAMPING} max={SPATIAL8D.MAX_DAMPING} step={0.01} onChange={(v) => { apply('audio_reverb_damping', v); if (settings.audio_reverb_preset !== 'CUSTOM') apply('audio_reverb_preset', 'CUSTOM') }} format={(v) => `${Math.round(v * 100)}%`} />
            <SliderRow label="Mix" value={settings.audio_reverb_mix} min={SPATIAL8D.MIN_MIX} max={SPATIAL8D.MAX_MIX} step={0.01} onChange={(v) => { apply('audio_reverb_mix', v); if (settings.audio_reverb_preset !== 'CUSTOM') apply('audio_reverb_preset', 'CUSTOM') }} format={(v) => `${Math.round(v * 100)}%`} />
          </>
        ) : null}

        <ToggleRow title="Spatial Audio" subtitle="Adds a short delay to the right channel for a wider stereo image." checked={settings.spatial_audio_enabled} disabled={effectsDisabled} onChange={(v) => apply('spatial_audio_enabled', v)} />
        <div className="border-b border-[var(--border)] px-4 py-3">
          <div className="mb-2 flex items-center justify-between">
            <div className="text-[13.5px] font-medium">Surround+</div>
            <div className="text-[11.5px] text-[var(--text-muted)]">{SURROUND_MODES.find((m) => m.key === normalizeSurroundMode(settings.surround_mode))?.tagline}</div>
          </div>
          <div className="flex flex-wrap gap-2">
            {SURROUND_MODES.map((mode) => (
              <button
                key={mode.key}
                type="button"
                disabled={effectsDisabled}
                title={mode.tagline}
                onClick={() => apply('surround_mode', mode.key)}
                className={classNames(
                  'rounded-full px-3.5 py-1.5 text-[12px] font-semibold transition-colors disabled:opacity-40',
                  normalizeSurroundMode(settings.surround_mode) === mode.key ? 'bg-[var(--accent)] text-black' : 'bg-white/6 text-[var(--text-secondary)] hover:bg-white/10 hover:text-white'
                )}
              >
                {mode.label}
              </button>
            ))}
          </div>
        </div>
        <ToggleRow title="Crossfeed" subtitle="Blends a little of each channel (low-passed) into the other for headphone listening." checked={settings.crossfeed_enabled} disabled={effectsDisabled} onChange={(v) => apply('crossfeed_enabled', v)} />
        {settings.crossfeed_enabled && !effectsDisabled ? (
          <SliderRow label="Crossfeed blend" value={settings.crossfeed_strength} min={0} max={1} step={0.01} onChange={(v) => apply('crossfeed_strength', v)} format={(v) => `${Math.round(v * 100)}%`} />
        ) : null}
        <ToggleRow title="Harmonic Exciter" subtitle="Adds gentle harmonic saturation for presence." checked={settings.harmonic_exciter_enabled} disabled={effectsDisabled} onChange={(v) => apply('harmonic_exciter_enabled', v)} />
        {settings.harmonic_exciter_enabled && !effectsDisabled ? (
          <SliderRow label="Exciter intensity" value={settings.harmonic_exciter_intensity} min={0} max={1} step={0.01} onChange={(v) => apply('harmonic_exciter_intensity', v)} format={(v) => `${Math.round(v * 100)}%`} />
        ) : null}
        <ToggleRow title="Tube Warmth" subtitle="Asymmetric soft saturation that adds even harmonics." checked={settings.tube_warmth_enabled} disabled={effectsDisabled} onChange={(v) => apply('tube_warmth_enabled', v)} />
        {settings.tube_warmth_enabled && !effectsDisabled ? (
          <SliderRow label="Tube warmth intensity" value={settings.tube_warmth_intensity} min={0} max={1} step={0.01} onChange={(v) => apply('tube_warmth_intensity', v)} format={(v) => `${Math.round(v * 100)}%`} />
        ) : null}
        <ToggleRow title="HDR Dynamics" subtitle="Dynamic range shaping before the limiter." checked={settings.hdr_dynamics_enabled} disabled={effectsDisabled} onChange={(v) => apply('hdr_dynamics_enabled', v)} />
        {settings.hdr_dynamics_enabled && !effectsDisabled ? (
          <div className="flex items-center gap-3 px-4 py-2">
            <span className="w-[150px] shrink-0 text-[12.5px] text-[var(--text-secondary)]">HDR mode</span>
            {(['Pure', 'Restoration'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => apply('hdr_mode', mode.toLowerCase())}
                className={classNames(
                  'rounded-full px-3 py-1 text-[12px] font-semibold',
                  String(settings.hdr_mode ?? '').toLowerCase() === mode.toLowerCase() ? 'bg-[var(--accent)] text-black' : 'bg-white/6 text-[var(--text-secondary)] hover:bg-white/10'
                )}
              >
                {mode}
              </button>
            ))}
          </div>
        ) : null}
        <ToggleRow title="Loudness contour" subtitle="Adds bass and treble compensation at low volumes." checked={settings.loudness_enabled} disabled={effectsDisabled} onChange={(v) => apply('loudness_enabled', v)} />
        {settings.loudness_enabled && !effectsDisabled ? (
          <SliderRow label="Compensation amount" value={settings.loudness_amount} min={0} max={1} step={0.01} onChange={(v) => apply('loudness_amount', v)} format={(v) => `${Math.round(v * 100)}%`} />
        ) : null}
        <ToggleRow title="Skip Silence" subtitle="Jumps over silent stretches while playing." checked={settings.skip_silence_enabled} disabled={effectsDisabled} onChange={(v) => apply('skip_silence_enabled', v)} />
      </section>

      {/* Gain */}
      <section className="card overflow-hidden">
        <div className="flex items-center gap-2 border-b border-[var(--border)] bg-white/[0.02] px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
          <Wind size={13} /> Gain &amp; headroom
        </div>
        <SliderRow label="Pre-gain" value={settings.pre_gain} min={-12} max={12} step={0.5} onChange={(v) => apply('pre_gain', v)} format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`} disabled={bitPerfect} />
        <SliderRow label="Post-gain" value={settings.post_gain} min={-12} max={12} step={0.5} onChange={(v) => apply('post_gain', v)} format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`} disabled={bitPerfect} />
        <div className="px-4 py-3 text-[11.5px] text-[var(--text-muted)]">
          The output limiter keeps peaks safe. Bit-Perfect mode bypasses the EQ, effects and gain stages.
        </div>
      </section>

      {/* Save preset dialog */}
      <Modal
        open={saveOpen}
        title="Save preset"
        onClose={() => setSaveOpen(false)}
        footer={
          <>
            <button type="button" onClick={() => setSaveOpen(false)} className="rounded-full bg-white/8 px-4 py-2 text-[13px]">
              Cancel
            </button>
            <button type="button" onClick={onSavePreset} disabled={!presetName.trim()} className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-[13px] font-semibold text-black disabled:opacity-40">
              <Plus size={14} /> Save preset
            </button>
          </>
        }
      >
        <input
          autoFocus
          type="text"
          value={presetName}
          onChange={(e) => setPresetName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onSavePreset();
          }}
          placeholder="Preset name"
          className="w-full rounded-xl border border-[var(--border-alt)] bg-black/30 px-3.5 py-2.5 text-[14px] outline-none focus:border-[var(--accent)]/60"
        />
        <div className="mt-2 text-[11.5px] text-[var(--text-muted)]">Saving over an existing custom preset name replaces it.</div>
      </Modal>
    </div>
  );
}
