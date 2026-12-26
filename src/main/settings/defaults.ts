import { EQ_BAND_COUNT, type SettingsMap } from '../../shared/settings'
import { defaultPeqBands, normalizePeqBands } from '../../shared/dsp'


export const DEFAULT_SETTINGS: SettingsMap = {
  appearance_theme_mode: 'dark',
  reduced_effects: false,
  classic_mini_player_dock: false,
  sidebar_collapsed: false,
  show_canvas: false,
  show_canvas_in_lyrics: true,
  spotify_canvas_auto_hide: false,
  prioritize_spotify_canvas: true,
  canvas_over_cellular: false,
  live_background_enabled: true,
  immersive_mode_enabled: true,
  progress_bar_style: 'Linear',
  track_change_transition: 'SKETCH',

  audio_quality_wifi: 'LOSSLESS',
  audio_quality_cellular: 'LOSSLESS',
  dolby_atmos: true,
  bit_perfect_mode: true,
  output_pcm_mode: 'PCM_16',
  skip_silence_enabled: false,
  playback_shuffle_enabled: false,
  playback_speed: 1,
  crossfade_enabled: true,
  crossfade_duration: 5,
  automix_enabled: false,
  automix_performance_mode: 'BALANCED',
  automix_analysis_enabled: true,
  automix_transition_time: 8,
  spatial_audio_enabled: false,
  audio_8d_enabled: false,
  audio_8d_speed_hz: 0.125,
  audio_8d_depth: 0.88,
  audio_reverb_enabled: false,
  audio_reverb_preset: 'ROOM',
  audio_reverb_room: 0.56,
  audio_reverb_damping: 0.48,
  audio_reverb_mix: 0.25,

  synced_lyrics: true,
  lyrics_blur: true,
  prioritize_syllable_sync: true,
  lyrics_sources: null,
  lyrics_source_order: null,
  translation_language: '',
  lyrics_style: 'Dynamic',

  download_quality: 'LOSSLESS',
  download_wifi_only: true,
  download_directory: '',

  jiosaavn_enabled: true,
  addon_sources_json: '[]',
  monochrome_focus_quality: 'HI_RES_LOSSLESS',
  monochrome_session_token: '',
  monochrome_session_expires_sec: 0,

  spotify_spdc_token: '',

  master_enabled: false,
  band_gains: new Array(EQ_BAND_COUNT).fill(0),
  selected_preset: 'Flat',
  saved_custom_presets: [],
  analog_bass_enabled: false,
  analog_bass_drive: 0.4,
  analog_bass_warmth: 0.7,
  analog_bass_drift: 0.2,
  analog_bass_pultec_boost: 0.5,
  analog_bass_pultec_cut: 0.3,
  analog_bass_pultec_freq: 2,
  tube_warmth_enabled: false,
  tube_warmth_intensity: 0.5,
  mobile_bass_enabled: false,
  mobile_bass_intensity: 0.5,
  harmonic_exciter_enabled: false,
  harmonic_exciter_intensity: 0.5,
  auto_device_profile: true,
  device_type: 'General',
  device_quality_tier: 0.6,
  crossfeed_enabled: false,
  crossfeed_strength: 0.5,
  sbc_mode_enabled: false,
  loudness_enabled: false,
  loudness_amount: 0.7,
  loudness_reference_phon: 80,
  peq_enabled: false,
  peq_bands: defaultPeqBands(),
  precise_gain_staging: true,
  pre_gain: 0,
  post_gain: 0,
  hi_res_enabled: false,
  hdr_dynamics_enabled: false,
  dbfb_mode: 'OFF',
  hdr_mode: 'OFF',
  surround_mode: 'OFF',

  close_to_tray: true,
  show_os_notifications: true,
  launch_at_login: false,
  onboarding_complete: false,
  bootstrap_version: 0,
  last_youtube_sync_at: 0,
  local_folders: [],
  window_bounds: null,
  last_playlist_sort: {}
}

export function normalizeSettings(raw: Record<string, unknown>): SettingsMap {
  const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS, ...raw }
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof SettingsMap)[]) {
    if (merged[key] === undefined || merged[key] === null) {
      // `null` is a meaningful value for lyrics_sources / lyrics_source_order / window_bounds
      if (key !== 'lyrics_sources' && key !== 'lyrics_source_order' && key !== 'window_bounds') {
        merged[key] = DEFAULT_SETTINGS[key]
      }
    }
  }
  if (Array.isArray(merged.band_gains) && merged.band_gains.length !== EQ_BAND_COUNT) {
    merged.band_gains = new Array(EQ_BAND_COUNT).fill(0)
  }
  merged.peq_bands = normalizePeqBands(merged.peq_bands)
  const theme = merged.appearance_theme_mode
  if (theme !== 'dark' && theme !== 'light' && theme !== 'system') merged.appearance_theme_mode = 'dark'
  return merged as unknown as SettingsMap
}
