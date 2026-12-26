/**
 * Port of Android core/music/lyrics/LyricsSource.kt.
 * The databases the lyrics engine can ask, in the order it asks them.
 */
export interface LyricsSourceDef {
  key: string
  label: string
  detail: string
  wordSynced: boolean
  hidden: boolean
}

export const LYRICS_SOURCES: LyricsSourceDef[] = [
  { key: 'LRC_RED', label: 'lrc.red', detail: 'Syllable-synced timings by recording', wordSynced: true, hidden: false },
  { key: 'BINI_LYRICS', label: 'BiniLyrics', detail: 'Syllable-synced timings, matched on the recording itself', wordSynced: true, hidden: false },
  { key: 'BETTER_LYRICS', label: 'BetterLyrics', detail: 'Syllable timings, word by word', wordSynced: true, hidden: false },
  { key: 'BETTER_LYRICS_PORTATO', label: 'BetterLyrics Portato', detail: 'QQ Music karaoke timings through BetterLyrics', wordSynced: true, hidden: false },
  { key: 'PAXSENIX', label: 'PaxSenix', detail: 'Syllable timings through the keyless provider', wordSynced: true, hidden: false },
  { key: 'PAXSENIX_SPOTIFY', label: 'PaxSenix: Spotify', detail: 'Spotify lyrics with PaxSenix fallback; API key required', wordSynced: false, hidden: false },
  { key: 'PAXSENIX_MUSIXMATCH', label: 'PaxSenix: Musixmatch', detail: 'Musixmatch timings with PaxSenix fallback; API key required', wordSynced: true, hidden: false },
  { key: 'LYRICS_PLUS', label: 'LyricsPlus', detail: 'Syllable by syllable, on community mirrors', wordSynced: true, hidden: false },
  { key: 'UNISON', label: 'Unison', detail: 'Contributed by listeners, so it has what nobody licensed', wordSynced: true, hidden: false },
  { key: 'YOUTUBE_TRANSCRIPT', label: 'YouTube captions', detail: 'Timed captions matched to the exact playing video', wordSynced: false, hidden: false },
  { key: 'YOUTUBE_MUSIC', label: 'YouTube Music', detail: "Plain lyrics from the playing video's Lyrics tab", wordSynced: false, hidden: false },
  { key: 'MEGALOBIZ', label: 'Megalobiz', detail: 'Community-made, whole-line LRC', wordSynced: false, hidden: true },
  { key: 'KUGOU', label: 'KuGou', detail: 'Whole lines, strong outside the English catalogue', wordSynced: false, hidden: false },
  { key: 'LRCLIB', label: 'LRCLIB', detail: 'Whole lines only, and always up', wordSynced: false, hidden: false },
  { key: 'MUSIXMATCH', label: 'Musixmatch', detail: 'Whole lines, from the biggest lyrics database there is', wordSynced: false, hidden: false },
  { key: 'GENIUS', label: 'Genius', detail: 'Plain text fallback, massive web catalogue', wordSynced: false, hidden: false }
]

export const OFFERED_LYRICS_SOURCES: LyricsSourceDef[] = LYRICS_SOURCES.filter((s) => !s.hidden)
export const DEFAULT_LYRICS_ORDER: string[] = LYRICS_SOURCES.map((s) => s.key)

export function lyricsSourceDef(key: string): LyricsSourceDef | undefined {
  return LYRICS_SOURCES.find((s) => s.key === key)
}

export function lyricsSourceLabel(key: string): string {
  return lyricsSourceDef(key)?.label ?? key
}

export interface LyricsFetchResult {
  source: string
  sourceLabel: string
  lines: import('./types').LyricsLine[]
  fromCache?: boolean
}

export interface LyricsSourceState {
  source: string
  state: 'pending' | 'found' | 'empty' | 'cancelled'
}

export interface LyricsFetchResponse {
  result: LyricsFetchResult | null
  providerStates: LyricsSourceState[]
  error?: string | null
}

export interface LyricsTranslateResponse {
  lines: import('./types').LyricsLine[]
  sourceLanguage?: string
  error?: string | null
}
