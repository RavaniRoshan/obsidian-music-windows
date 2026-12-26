import { useState } from 'react';
import { CircleAlert, Plus, RotateCcw, Save, SlidersHorizontal, Sparkles, Trash2, Waves, Wind } from 'lucide-react';
import type { SettingsMap } from '@shared/settings';
import { useAppStore } from '../stores/appStore';
import { classNames } from '../lib/format';
import { Modal } from '../components/ui';
import {
  BUILT_IN_EQ_PRESETS,
  DBFB_MODES,
  EQ_BAND_COUNT,
  EQ_BAND_FREQUENCIES,
  EQ_BAND_LABELS,
  EQ_MAX_DB,
  EQ_MIN_DB,
  PEQ_BAND_COUNT,
  PULTEC_FREQUENCIES,
  REVERB_PRESET_ORDER,
  REVERB_PRESETS,
  SPATIAL8D,
  SURROUND_MODES,
  defaultPeqBands,
  normalizeSurroundMode,
  type EqPreset,
  type PeqBand,
  type ReverbPresetKey
} from '../audio/dspPresets';
import { DEVICE_PROFILES, normalizePeqBands } from '@shared/dsp';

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
          <>
            <SliderRow label="Bass drive (harmonics)" value={settings.analog_bass_drive} min={0} max={1} step={0.01} onChange={(v) => apply('analog_bass_drive', v)} format={(v) => `${Math.round(v * 100)}%`} />
            <SliderRow label="Pultec boost" value={settings.analog_bass_pultec_boost} min={0} max={1} step={0.01} onChange={(v) => apply('analog_bass_pultec_boost', v)} format={(v) => `+${(v * 8).toFixed(1)} dB`} />
            <SliderRow label="Pultec cut" value={settings.analog_bass_pultec_cut} min={0} max={1} step={0.01} onChange={(v) => apply('analog_bass_pultec_cut', v)} format={(v) => `-${(v * 4).toFixed(1)} dB`} />
            <div className="flex items-center gap-3 px-4 py-2">
              <span className="w-[150px] shrink-0 text-[12.5px] text-[var(--text-secondary)]">Pultec center frequency</span>
              <div className="flex flex-wrap gap-2">
                {PULTEC_FREQUENCIES.map((freq, idx) => (
                  <button
                    key={freq}
                    type="button"
                    onClick={() => apply('analog_bass_pultec_freq', idx)}
                    className={classNames(
                      'rounded-full px-3 py-1 text-[12px] font-semibold transition-colors',
                      Math.round(Number(settings.analog_bass_pultec_freq ?? 2)) === idx ? 'bg-[var(--accent)] text-black' : 'bg-white/6 text-[var(--text-secondary)] hover:bg-white/10'
                    )}
                  >
                    {freq} Hz
                  </button>
                ))}
              </div>
            </div>
          </>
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
        <ToggleRow title="Dynamic Bass (DBFB)" subtitle="Adds low-end impact on top of the bass boost." checked={settings.dbfb_mode !== 'OFF'} disabled={effectsDisabled} onChange={(v) => apply('dbfb_mode', v ? 'Normal' : 'OFF')} />
        {settings.dbfb_mode !== 'OFF' && !effectsDisabled ? (
          <div className="flex items-center gap-3 px-4 py-2">
            <span className="w-[150px] shrink-0 text-[12.5px] text-[var(--text-secondary)]">DBFB mode</span>
            <div className="flex flex-wrap gap-2">
              {DBFB_MODES.filter((m) => m.key !== 'OFF').map((mode) => (
                <button
                  key={mode.key}
                  type="button"
                  onClick={() => apply('dbfb_mode', mode.key)}
                  className={classNames(
                    'rounded-full px-3 py-1 text-[12px] font-semibold transition-colors',
                    String(settings.dbfb_mode) === mode.key ? 'bg-[var(--accent)] text-black' : 'bg-white/6 text-[var(--text-secondary)] hover:bg-white/10'
                  )}
                >
                  {mode.label} (+{mode.gainDb} dB)
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <ToggleRow title="Hi-Res Mode" subtitle="Adds air above 12 kHz for high-frequency detail." checked={settings.hi_res_enabled} disabled={effectsDisabled} onChange={(v) => apply('hi_res_enabled', v)} />
        <ToggleRow title="Bluetooth SBC Conditioning" subtitle="Prepares audio for Bluetooth SBC: trims the inaudible top octave, controls HF crest and applies -1 dB headroom." checked={settings.sbc_mode_enabled} disabled={effectsDisabled} onChange={(v) => apply('sbc_mode_enabled', v)} />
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
          <>
            <SliderRow label="Compensation amount" value={settings.loudness_amount} min={0} max={1} step={0.01} onChange={(v) => apply('loudness_amount', v)} format={(v) => `${Math.round(v * 100)}%`} />
            <SliderRow label="Reference loudness" value={settings.loudness_reference_phon} min={20} max={90} step={1} onChange={(v) => apply('loudness_reference_phon', v)} format={(v) => `${v} phon`} />
          </>
        ) : null}
        <ToggleRow title="Skip Silence" subtitle="Jumps over silent stretches while playing." checked={settings.skip_silence_enabled} disabled={effectsDisabled} onChange={(v) => apply('skip_silence_enabled', v)} />
      </section>

      {/* Output & device profile */}
      <section className="card overflow-hidden">
        <div className="flex items-center gap-2 border-b border-[var(--border)] bg-white/[0.02] px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
          <SlidersHorizontal size={13} /> Output &amp; device profile
        </div>
        <div className="flex flex-wrap items-center gap-2 px-4 py-3">
          <span className="w-[150px] text-[12.5px] text-[var(--text-secondary)]">Output type</span>
          {DEVICE_PROFILES.map((dev) => (
            <button
              key={dev.key}
              type="button"
              disabled={effectsDisabled}
              onClick={() => apply('device_type', dev.key)}
              className={classNames(
                'rounded-full px-3 py-1 text-[12px] font-semibold transition-colors disabled:opacity-40',
                String(settings.device_type ?? 'General') === dev.key ? 'bg-[var(--accent)] text-black' : 'bg-white/6 text-[var(--text-secondary)] hover:bg-white/10 hover:text-white'
              )}
            >
              {dev.label}
            </button>
          ))}
        </div>
        <SliderRow label="Driver quality tier" value={settings.device_quality_tier} min={0} max={1} step={0.01} onChange={(v) => apply('device_quality_tier', v)} format={(v) => (v < 0.34 ? 'Budget' : v < 0.67 ? 'Mid' : 'Flagship')} disabled={effectsDisabled} />
        <div className="px-4 py-2.5 text-[11.5px] text-[var(--text-muted)]">Scales the bass / treble extension of the device-aware effects (bass boost, DBFB, loudness contour, Hi-Res mode).</div>
      </section>

      {/* Parametric EQ */}
      <section className="card overflow-hidden">
        <ToggleRow title="Parametric EQ (16 bands)" subtitle="Surgical peaking filters with per-band frequency, gain (±15 dB) and Q (0.1–18)." checked={settings.peq_enabled} disabled={effectsDisabled} onChange={(v) => apply('peq_enabled', v)} />
        {settings.peq_enabled && !effectsDisabled ? (
          <div className="flex flex-col gap-1.5 px-4 py-3">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-[11.5px] text-[var(--text-muted)]">Enable a band and adjust frequency, gain and Q.</span>
              <button
                type="button"
                onClick={() => apply('peq_bands', defaultPeqBands())}
                className="text-[12px] font-medium text-[var(--accent)] hover:underline"
              >
                Reset all
              </button>
            </div>
            {(settings.peq_bands && settings.peq_bands.length === PEQ_BAND_COUNT ? settings.peq_bands : defaultPeqBands()).map((band: PeqBand, index: number) => (
              <div key={index} className="flex items-center gap-2">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={band.enabled}
                  aria-label={`PEQ band ${index + 1} enabled`}
                  onClick={() => {
                    const next = normalizePeqBands(settings.peq_bands)
                    next[index] = { ...next[index], enabled: !next[index].enabled }
                    apply('peq_bands', next)
                  }}
                  className={classNames(
                    'flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-[10px] font-bold transition-colors',
                    band.enabled ? 'border-[var(--accent)] bg-[var(--accent)] text-black' : 'border-white/15 text-transparent'
                  )}
                >
                  ✓
                </button>
                <span className="w-5 shrink-0 text-[10.5px] text-[var(--text-muted)]">{index + 1}</span>
                <input
                  type="number"
                  aria-label={`PEQ band ${index + 1} frequency (Hz)`}
                  value={Math.round(band.frequencyHz)}
                  min={20}
                  max={20000}
                  step={1}
                  onChange={(e) => {
                    const next = normalizePeqBands(settings.peq_bands)
                    next[index] = { ...next[index], frequencyHz: Number(e.target.value) || next[index].frequencyHz }
                    apply('peq_bands', next)
                  }}
                  className="w-[76px] shrink-0 rounded-lg border border-[var(--border-alt)] bg-black/40 px-2 py-1 text-[11.5px] outline-none focus:border-[var(--accent)]/60"
                />
                <span className="w-[26px] shrink-0 text-[10.5px] text-[var(--text-muted)]">Hz</span>
                <input
                  type="range"
                  aria-label={`PEQ band ${index + 1} gain`}
                  min={-15}
                  max={15}
                  step={0.5}
                  value={band.gainDb}
                  onChange={(e) => {
                    const next = normalizePeqBands(settings.peq_bands)
                    next[index] = { ...next[index], gainDb: Number(e.target.value) }
                    apply('peq_bands', next)
                  }}
                  className="obsidian-range flex-1"
                  style={{ background: `linear-gradient(to right, var(--accent) ${((band.gainDb + 15) / 30) * 100}%, rgba(255,255,255,0.14) ${((band.gainDb + 15) / 30) * 100}%)` }}
                />
                <span className="w-[52px] shrink-0 text-right text-[11px] tabular-nums text-[var(--text-secondary)]">{band.gainDb > 0 ? '+' : ''}{band.gainDb.toFixed(1)} dB</span>
                <input
                  type="range"
                  aria-label={`PEQ band ${index + 1} Q`}
                  min={0.1}
                  max={18}
                  step={0.1}
                  value={band.q}
                  onChange={(e) => {
                    const next = normalizePeqBands(settings.peq_bands)
                    next[index] = { ...next[index], q: Number(e.target.value) }
                    apply('peq_bands', next)
                  }}
                  className="obsidian-range w-[72px] shrink-0"
                  style={{ background: `linear-gradient(to right, var(--accent) ${((band.q - 0.1) / 17.9) * 100}%, rgba(255,255,255,0.14) ${((band.q - 0.1) / 17.9) * 100}%)` }}
                />
                <span className="w-[34px] shrink-0 text-right text-[11px] tabular-nums text-[var(--text-secondary)]">Q {band.q.toFixed(1)}</span>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      {/* Gain */}
      <section className="card overflow-hidden">
        <div className="flex items-center gap-2 border-b border-[var(--border)] bg-white/[0.02] px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
          <Wind size={13} /> Gain &amp; headroom
        </div>
        <SliderRow label="Pre-gain" value={settings.pre_gain} min={-12} max={12} step={0.5} onChange={(v) => apply('pre_gain', v)} format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`} disabled={bitPerfect} />
        <SliderRow label="Post-gain" value={settings.post_gain} min={-12} max={12} step={0.5} onChange={(v) => apply('post_gain', v)} format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`} disabled={bitPerfect} />
        <div className="flex items-center gap-3 px-4 py-2.5">
          <span className="w-[150px] shrink-0 text-[12.5px] text-[var(--text-secondary)]">Output precision</span>
          <select
            value={settings.output_pcm_mode}
            onChange={(e) => apply('output_pcm_mode', e.target.value)}
            className="rounded-xl border border-[var(--border-alt)] bg-black/40 px-3 py-1.5 text-[12.5px] outline-none focus:border-[var(--accent)]/60"
            aria-label="Output precision"
          >
            <option value="PCM_16">16-bit PCM</option>
            <option value="FLOAT_32">32-bit float</option>
          </select>
          <span className="text-[11.5px] text-[var(--text-muted)]">Web Audio processes in 32-bit float; the selected precision is shown in the Audio pipeline.</span>
        </div>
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
