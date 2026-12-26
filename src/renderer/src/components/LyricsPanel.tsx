import { useEffect, useMemo, useRef } from 'react';
import { ChevronDown, Languages, Mic2 } from 'lucide-react';
import type { LyricsLine } from '@shared/types';
import { LYRICS_SOURCES, lyricsSourceLabel, type LyricsSourceState } from '@shared/lyrics';
import { activeLineIndex, isWordSynced, revealedChars } from '@shared/lyricsModels';
import { COMMON_TRANSLATION_LANGUAGES } from '@shared/translationLanguages';
import { useAppStore } from '../stores/appStore';
import { useLyricsStore } from '../stores/lyricsStore';
import { usePlayerStore } from '../stores/playerStore';
import { classNames } from '../lib/format';
import { DropdownMenu, Spinner } from './ui';

function sweepFraction(lines: LyricsLine[], index: number, pos: number): number {
  const line = lines[index]
  if (!line) return 0
  if ((line.words?.length ?? 0) > 0) {
    const chars = revealedChars(line, pos)
    return Math.min(1, Math.max(0, chars / Math.max(1, line.text.length)))
  }
  const end = line.sungUntilMs ?? (lines[index + 1]?.timeMs ?? line.timeMs + 4000)
  if (end <= line.timeMs) return pos >= line.timeMs ? 1 : 0
  return Math.min(1, Math.max(0, (pos - line.timeMs) / (end - line.timeMs)))
}

export function LyricsPanel() {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const positionMs = usePlayerStore((s) => s.positionMs);
  const lyrics = useLyricsStore((s) => s.lyrics);
  const loading = useLyricsStore((s) => s.loading);
  const error = useLyricsStore((s) => s.error);
  const providerStates = useLyricsStore((s) => s.providerStates);
  const translatedLines = useLyricsStore((s) => s.translatedLines);
  const translating = useLyricsStore((s) => s.translating);
  const translationError = useLyricsStore((s) => s.translationError);
  const reloadFromSource = useLyricsStore((s) => s.reloadFromSource);
  const translate = useLyricsStore((s) => s.translate);
  const clearTranslation = useLyricsStore((s) => s.clearTranslation);
  const loadForTrack = useLyricsStore((s) => s.loadForTrack);
  const settings = useAppStore((s) => s.settings);
  const setSetting = useAppStore((s) => s.setSetting);
  const pushToast = useAppStore((s) => s.pushToast);
  const activeRef = useRef<HTMLDivElement | null>(null);

  const displayedLines = translatedLines ?? lyrics?.lines ?? [];
  const activeIndex = useMemo(() => activeLineIndex(displayedLines, positionMs), [displayedLines, positionMs]);

  useEffect(() => {
    const el = activeRef.current;
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [activeIndex]);

  useEffect(() => {
    if (currentTrack) void loadForTrack(currentTrack);
  }, [currentTrack, loadForTrack]);

  const onLanguageChange = async (code: string): Promise<void> => {
    try {
      await setSetting('translation_language', code);
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error');
    }
    if (code) await translate(code);
    else clearTranslation();
  };

  const onPickSource = async (source: string): Promise<void> => {
    if (!currentTrack) return;
    await reloadFromSource(currentTrack, source);
  };

  const wordSynced = lyrics ? lyrics.lines.some((l) => isWordSynced(l)) : false;
  const activeLanguage = settings?.translation_language ?? '';
  const blurUnfocused = settings?.lyrics_blur !== false;
  const lyricsStyle = settings?.lyrics_style ?? 'Dynamic';

  /**
   * Active lyric line. Word-synced lines animate word by word (karaoke fill), other lines
   * use a single sweep across the line.
   */
  const renderActiveText = (line: LyricsLine, pct: number, isKinetic: boolean) => {
    const words = line.words ?? []
    if (words.length === 0) {
      return (
        <div
          className="leading-snug font-semibold tracking-tight text-white"
          style={{
            backgroundImage: `linear-gradient(to right, #ffffff ${pct}%, rgba(255,255,255,0.38) ${pct}%)`,
            WebkitBackgroundClip: 'text',
            backgroundClip: 'text',
            color: 'transparent',
            fontFamily: 'var(--font-display)'
          }}
        >
          {line.text}
        </div>
      )
    }
    return (
      <div className="flex flex-wrap items-baseline gap-x-[0.3em] gap-y-0.5">
        {words.map((word, wi) => {
          const sung = positionMs >= word.endMs
          const current = positionMs >= word.startMs && positionMs < word.endMs
          const frac = current ? Math.min(1, Math.max(0, (positionMs - word.startMs) / Math.max(1, word.endMs - word.startMs))) : sung ? 1 : 0
          const wordPct = Math.round(frac * 100)
          return (
            <span
              key={wi}
              data-word-state={sung ? 'sung' : current ? 'current' : 'upcoming'}
              className={classNames(
                'inline-block origin-left transition-transform duration-200 ease-out',
                isKinetic && (current ? 'scale-[1.12]' : sung ? 'scale-[1.02]' : 'scale-[0.96]')
              )}
              style={{
                backgroundImage: `linear-gradient(to right, #ffffff ${wordPct}%, rgba(255,255,255,0.38) ${wordPct}%)`,
                WebkitBackgroundClip: 'text',
                backgroundClip: 'text',
                color: 'transparent',
                fontFamily: 'var(--font-display)'
              }}
            >
              {word.text}
            </span>
          )
        })}
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Top controls */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <DropdownMenu
          align="start"
          side="bottom"
          contentClassName="w-[340px] max-h-[340px] overflow-y-auto"
          trigger={
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-full bg-white/6 px-3.5 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] hover:bg-white/10 hover:text-white"
            >
              <Mic2 size={13} />
              {lyrics ? lyrics.sourceLabel : 'Lyrics'}
              {lyrics ? <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">{wordSynced ? 'SYNC' : 'LINE'}</span> : null}
              <ChevronDown size={13} />
            </button>
          }
          items={[
            { label: 'LYRICS PROVIDER', disabled: true },
            ...LYRICS_SOURCES.map((srcDef) => {
              const state: LyricsSourceState | undefined = providerStates.find((p) => p.source === srcDef.key)
              const isActive = lyrics?.source === srcDef.key
              return {
                label: (
                  <span className="flex min-w-0 flex-col">
                    <span className="flex items-center gap-1.5 text-[12.5px] font-medium">
                      {srcDef.label}
                      {srcDef.wordSynced ? (
                        <span className="rounded bg-[var(--accent)]/20 px-1.5 py-[1px] text-[9.5px] uppercase tracking-wide text-[var(--accent-light)]">Word</span>
                      ) : null}
                      {isActive ? <span className="text-[10px] text-[var(--accent)]">active</span> : null}
                    </span>
                    <span className="text-[11px] leading-snug text-[var(--text-muted)]">{srcDef.detail}</span>
                  </span>
                ),
                hint: isActive ? '✓' : state?.state === 'empty' ? 'none' : state?.state === 'found' ? '↗' : '',
                onSelect: () => void onPickSource(srcDef.key)
              }
            })
          ]}
        />

        <div className="ml-auto flex items-center gap-2">
          <Languages size={14} className="text-[var(--text-muted)]" />
          <select
            value={activeLanguage}
            onChange={(e) => void onLanguageChange(e.target.value)}
            className="rounded-full border border-[var(--border-alt)] bg-black/40 px-3 py-1.5 text-[12px] outline-none focus:border-[var(--accent)]/60"
            aria-label="Translate lyrics"
          >
            <option value="">No translation</option>
            {COMMON_TRANSLATION_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </select>
          {translating ? <Spinner size={13} className="text-[var(--accent)]" /> : null}
        </div>
      </div>

      {translationError ? <div className="mb-2 text-[11.5px] text-[#ff8a8c]">{translationError}</div> : null}

      {/* Body */}
      <div className="min-h-0 flex-1 overflow-y-auto pr-2">
        {loading ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-[var(--text-secondary)]">
            <Spinner size={22} className="text-[var(--accent)]" />
            <div className="text-[13px]">Finding lyrics…</div>
          </div>
        ) : !lyrics ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
            <Mic2 size={32} className="text-[var(--text-muted)]" />
            <div className="text-[14px] font-medium text-[var(--text-secondary)]">No lyrics found</div>
            <div className="max-w-sm text-[12.5px] leading-relaxed text-[var(--text-muted)]">
              {error ??
                (currentTrack
                  ? `No enabled provider had lyrics for “${currentTrack.title}”. Pick a provider above to try one directly.`
                  : 'Play a song to load its lyrics.')}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-1 pb-4">
            {displayedLines.map((line, index) => {
              const isGap = line.text.trim().length === 0;
              if (isGap) return <div key={`gap-${index}`} className="h-5 shrink-0" aria-hidden />;
              const active = index === activeIndex;
              const distance = Math.abs(index - activeIndex);
              const frac = active ? sweepFraction(displayedLines, index, positionMs) : 0;
              const pct = Math.round(frac * 100);
              const isKinetic = lyricsStyle === 'Kinetic';
              const isClassic = lyricsStyle === 'Classic';
              const isTimeline = lyricsStyle === 'Timeline';
              const activeSizeClass = isKinetic ? 'text-[32px] font-black' : isClassic ? 'text-[23px]' : 'text-[28px]';
              const applyBlur = !active && !isClassic && blurUnfocused && distance > 1;
              return (
                <div
                  key={`${index}-${line.timeMs}`}
                  ref={active ? activeRef : undefined}
                  data-active={active ? 'true' : 'false'}
                  data-lyrics-style={lyricsStyle}
                  className={classNames(
                    'relative transition-[transform,opacity] duration-300 will-change-transform',
                    isTimeline && 'pl-5',
                    !active && !isClassic && 'scale-[0.97]',
                    active && 'origin-left scale-100 py-1',
                    applyBlur && 'blur-[1.2px]'
                  )}
                >
                  {isTimeline ? (
                    <span
                      aria-hidden
                      className={classNames(
                        'absolute left-0 top-[10px] h-2 w-2 rounded-full transition-[transform,opacity,background-color] duration-300',
                        active ? 'scale-125 bg-[var(--accent)] shadow-[0_0_12px_var(--accent)]' : 'bg-white/20'
                      )}
                    />
                  ) : null}
                  {isTimeline ? <span aria-hidden className="absolute left-[3.5px] top-0 h-full w-px bg-white/8" /> : null}
                  {active && !isClassic ? (
                    <div className={`${activeSizeClass} lyric-pulse`}>{renderActiveText(line, pct, isKinetic)}</div>
                  ) : (
                    <div
                      className={classNames(
                        'leading-snug font-semibold tracking-tight',
                        active ? `${activeSizeClass} text-white` : 'text-[19px] text-[var(--text-secondary)]',
                        active && isKinetic && 'lyric-pop'
                      )}
                      style={
                        active
                          ? { fontFamily: 'var(--font-display)' }
                          : {
                              opacity: Math.max(0.28, 0.8 - distance * 0.14),
                              fontFamily: 'var(--font-display)'
                            }
                      }
                    >
                      {line.text}
                    </div>
                  )}
                  {active && isTimeline ? (
                    <div className="mt-1.5 h-[3px] w-full max-w-[360px] overflow-hidden rounded-full bg-white/10">
                      <div className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-200" style={{ width: `${pct}%` }} />
                    </div>
                  ) : null}
                  {line.translatedText ? (
                    <div className={classNames('mt-0.5 leading-snug', active ? 'text-[14.5px] text-[var(--accent-light)]' : 'text-[12.5px] text-[var(--text-muted)]')}>
                      {line.translatedText}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export function LyricsSourcePill({ source }: { source: string | null }) {
  if (!source) return null;
  return <span className="text-[11px] text-[var(--text-muted)]">{lyricsSourceLabel(source)}</span>;
}
