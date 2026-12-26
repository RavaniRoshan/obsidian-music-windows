import type { AudioQuality, DownloadQuality } from './types'
import type { PeqBand } from './dsp'

/**
 * Every setting the app persists. Keys intentionally mirror the Android app's
 * SharedPreferences names (UserPreferencesManager.kt) so behaviour and docs line up 1:1.
 */
export interface SettingsMap {
  // Appearance
  appearance_theme_mode: 'dark' | 'light' | 'system'
  reduced_effects: boolean
  classic_mini_player_dock: boolean
  sidebar_collapsed: boolean
  show_canvas: boolean
  show_canvas_in_lyrics: boolean
  spotify_canvas_auto_hide: boolean
  prioritize_spotify_canvas: boolean
  canvas_over_cellular: boolean
  live_background_enabled: boolean
  immersive_mode_enabled: boolean
  progress_bar_style: string
  track_change_transition: string

  // Playback
  audio_quality_wifi: AudioQuality
  audio_quality_cellular: AudioQuality
  dolby_atmos: boolean
  bit_perfect_mode: boolean
  output_pcm_mode: 'PCM_16' | 'FLOAT_32'
  skip_silence_enabled: boolean
  playback_shuffle_enabled: boolean
  playback_speed: number
  crossfade_enabled: boolean
  crossfade_duration: number
  automix_enabled: boolean
  automix_performance_mode: 'EFFICIENT' | 'BALANCED' | 'PERFORMANCE'
  automix_analysis_enabled: boolean
  automix_transition_time: number
  spatial_audio_enabled: boolean
  audio_8d_enabled: boolean
  audio_8d_speed_hz: number
  audio_8d_depth: number
  audio_reverb_enabled: boolean
  audio_reverb_preset: 'STUDIO' | 'ROOM' | 'HALL' | 'ARENA' | 'CHURCH' | 'CUSTOM'
  audio_reverb_room: number
  audio_reverb_damping: number
  audio_reverb_mix: number

  // Lyrics
  synced_lyrics: boolean
  lyrics_blur: boolean
  prioritize_syllable_sync: boolean
  lyrics_sources: string[] | null
  lyrics_source_order: string[] | null
  translation_language: string
  lyrics_style: string

  // Downloads
  download_quality: DownloadQuality
  download_wifi_only: boolean
  download_directory: string

  // Sources
  jiosaavn_enabled: boolean
  addon_sources_json: string
  monochrome_focus_quality: string
  monochrome_session_token: string
  monochrome_session_expires_sec: number

  // Spotify
  spotify_spdc_token: string

  // Equalizer / JadOO DSP state
  master_enabled: boolean
  band_gains: number[]
  selected_preset: string
  saved_custom_presets: { name: string; gains: number[] }[]
  analog_bass_enabled: boolean
  analog_bass_drive: number
  analog_bass_warmth: number
  analog_bass_drift: number
  analog_bass_pultec_boost: number
  analog_bass_pultec_cut: number
  analog_bass_pultec_freq: number
  tube_warmth_enabled: boolean
  tube_warmth_intensity: number
  mobile_bass_enabled: boolean
  mobile_bass_intensity: number
  harmonic_exciter_enabled: boolean
  harmonic_exciter_intensity: number
  auto_device_profile: boolean
  device_type: string
  device_quality_tier: number
  crossfeed_enabled: boolean
  crossfeed_strength: number
  sbc_mode_enabled: boolean
  loudness_enabled: boolean
  loudness_amount: number
  loudness_reference_phon: number
  peq_enabled: boolean
  peq_bands: PeqBand[]
  precise_gain_staging: boolean
  pre_gain: number
  post_gain: number
  hi_res_enabled: boolean
  hdr_dynamics_enabled: boolean
  dbfb_mode: string
  hdr_mode: string
  surround_mode: string

  // App state
  close_to_tray: boolean
  show_os_notifications: boolean
  launch_at_login: boolean
  onboarding_complete: boolean
  bootstrap_version: number
  last_youtube_sync_at: number
  local_folders: string[]
  window_bounds: { x?: number; y?: number; width: number; height: number; maximized: boolean } | null
  last_playlist_sort: Record<string, string>
}

export const EQ_BAND_COUNT = 15
