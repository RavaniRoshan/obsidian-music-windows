import { beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openDatabase } from '../../src/main/db/connection'
import { clearLyricsCaches, fetchLyrics, fetchLyricsFromSource } from '../../src/main/lyrics/repository'
import { translateLyrics } from '../../src/main/lyrics/translation'

beforeAll(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-live-lyrics-'))
  openDatabase(path.join(dir, 'obsidian.db'))
})

describe('Lyrics providers (live)', () => {
  it('finds synced lyrics for a popular song from the default provider order', async () => {
    clearLyricsCaches()
    const res = await fetchLyrics({
      videoId: 'JCf7lKL1UQ4',
      title: 'Big Dawgs',
      artist: 'Hanumankind',
      durationMs: 191000,
      album: 'Big Dawgs',
      prioritizeSyllableSync: true
    })
    console.log('Provider states:', JSON.stringify(res.providerStates))
    if (!res.result) {
      console.log('No lyrics found from any provider')
      return
    }
    console.log('Lyrics source:', res.result.source, res.result.sourceLabel, 'lines:', res.result.lines.length)
    expect(res.result.lines.length).toBeGreaterThan(0)
    expect(res.result.lines.some((l) => l.text.trim().length > 0)).toBe(true)
    expect(res.result.lines.some((l) => l.timeMs > 0)).toBe(true)
  }, 120_000)

  it('fetches lyrics from LRCLIB directly', async () => {
    const res = await fetchLyricsFromSource('LRCLIB', {
      videoId: 'live-lrclib-test',
      title: 'Blinding Lights',
      artist: 'The Weeknd',
      durationMs: 200040
    })
    expect(res).not.toBeNull()
    expect(res?.source).toBe('LRCLIB')
    const timed = res?.lines.filter((l) => l.timeMs > 0) ?? []
    expect(timed.length).toBeGreaterThan(3)
    expect(res?.lines.some((l) => /blinding lights|tryna call/i.test(l.text))).toBe(true)
  }, 60_000)

  it('fetches lyrics from LyricsPlus directly', async () => {
    const res = await fetchLyricsFromSource('LYRICS_PLUS', {
      videoId: 'live-lyricsplus-test',
      title: 'Blinding Lights',
      artist: 'The Weeknd',
      durationMs: 200040
    })
    console.log('LyricsPlus result:', res ? `${res.lines.length} lines, words=${res.lines.some((l) => (l.words?.length ?? 0) > 0)}` : 'null')
    if (res) {
      expect(res.lines.length).toBeGreaterThan(0)
    }
  }, 60_000)

  it('fetches lyrics from BetterLyrics directly', async () => {
    const res = await fetchLyricsFromSource('BETTER_LYRICS', {
      videoId: 'live-betterlyrics-test',
      title: 'Blinding Lights',
      artist: 'The Weeknd',
      durationMs: 200040
    })
    console.log('BetterLyrics result:', res ? `${res.lines.length} lines` : 'null')
    if (res) expect(res.lines.length).toBeGreaterThan(0)
  }, 60_000)

  it('fetches lyrics from BiniLyrics directly', async () => {
    const res = await fetchLyricsFromSource('BINI_LYRICS', {
      videoId: 'live-binilyrics-test',
      title: 'Blinding Lights',
      artist: 'The Weeknd',
      durationMs: 200040
    })
    console.log('BiniLyrics result:', res ? `${res.lines.length} lines` : 'null')
    if (res) expect(res.lines.length).toBeGreaterThan(0)
  }, 60_000)

  it('translates lyrics lines to Hindi', async () => {
    const res = await translateLyrics(
      [
        { timeMs: 0, text: 'I have been on my own for long enough' },
        { timeMs: 4000, text: 'Maybe you can show me how to love' }
      ],
      'hi'
    )
    expect(res).not.toBeNull()
    expect(res?.lines[0].translatedText).toBeTruthy()
    expect(res?.lines[0].translatedText).not.toBe('I have been on my own for long enough')
    console.log('Translated:', res?.lines.map((l) => l.translatedText).join(' | '))
  }, 60_000)
})
