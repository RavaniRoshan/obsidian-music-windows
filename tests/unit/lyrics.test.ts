import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openDatabase, closeDatabase, getDb } from '../../src/main/db/connection'
import {
  decodeEntities,
  parseEnhancedLrc,
  parseKaraoke,
  parseLrc,
  parseProviderLyrics,
  parseTtml,
  forLyricsSearch,
  artistForLyricsSearch,
  looksLikeKaraoke,
  ttmlTime,
  unwrapProviderPayload
} from '../../src/main/lyrics/parsers'
import { activeLineIndex, isWordSynced, lineEndMs, revealedChars, withBackgroundVocals, withInstrumentalGaps, wordsFromRuns } from '../../src/shared/lyricsModels'
import { clearLyricsCaches, fetchLyrics, PROVIDERS, readSidecarLyrics } from '../../src/main/lyrics/repository'
import { createTranslationBatches, translateLyrics } from '../../src/main/lyrics/translation'
import type { LyricsLine } from '../../src/shared/types'

describe('LyricsQuery cleaning (port of LyricsEngineTest.testForLyricsSearchCleansNoise)', () => {
  it('cleans noise from titles and artists', () => {
    expect(forLyricsSearch('Levitating (feat. DaBaby) [Official Video]')).toBe('Levitating')
    expect(forLyricsSearch('Blinding Lights (Official Music Video)')).toBe('Blinding Lights')
    expect(forLyricsSearch('Bohemian Rhapsody (Remastered 2011)')).toBe('Bohemian Rhapsody (Remastered 2011)')
    expect(artistForLyricsSearch('Queen - Topic')).toBe('Queen')
    expect(artistForLyricsSearch('The Weeknd')).toBe('The Weeknd')
  })
})

describe('TTML parsing (port of LyricsEngineTest.testTtmlLyricsParsingWithWordSyncAndBackgroundVocals)', () => {
  const ttml = `<?xml version="1.0" encoding="utf-8"?>
<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata">
  <head>
    <metadata>
      <ttm:agent xml:id="v1" type="person" />
      <ttm:agent xml:id="v2" type="other" />
    </metadata>
  </head>
  <body>
    <div>
      <p begin="00:05.100" end="00:08.500" ttm:agent="v1">
        <span begin="00:05.100" end="00:05.500">Is </span>
        <span begin="00:05.500" end="00:06.000">this </span>
        <span begin="00:06.000" end="00:07.000">the </span>
        <span begin="00:07.000" end="00:08.500">real </span>
        <span begin="00:07.500" end="00:08.500" ttm:role="x-bg">(Real life)</span>
      </p>
    </div>
  </body>
</tt>`

  it('parses word timings and extracts background vocals', () => {
    const parsed = parseTtml(ttml)
    expect(parsed.length).toBeGreaterThan(0)
    const line = parsed.find((l) => l.text.trim().length > 0 && !l.isBackground)!
    expect(line.timeMs).toBe(5100)
    expect(isWordSynced(line)).toBe(true)
    expect(line.words?.map((w) => w.text)).toEqual(['Is', 'this', 'the', 'real'])
    expect(line.words?.[0]).toMatchObject({ startMs: 5100, endMs: 5500 })
    expect(line.words?.[1]).toMatchObject({ startMs: 5500, endMs: 6000 })
    expect(line.text).toBe('Is this the real')
    // background vocal becomes a following background line
    const bg = parsed.find((l) => l.isBackground)
    expect(bg?.text).toBe('(Real life)')
    expect(bg?.timeMs).toBe(7500)
  })

  it('parses plain timed paragraphs without word spans', () => {
    const parsed = parseTtml('<tt><body><div><p begin="00:01.000" end="00:03.500">Hello world</p></div></body></tt>')
    expect(parsed).toContainEqual({ timeMs: 1000, text: 'Hello world', sungUntilMs: 3500 })
    expect(parsed.some((l) => l.timeMs === 0 && l.text === '')).toBe(false) // first line < 4s → no leading gap? 1000 < 4000 so no gap
  })

  it('skips translation / romanization paragraphs', () => {
    const parsed = parseTtml(`<tt><body><div>
      <p begin="00:01.000" end="00:02.000">Original line</p>
      <p begin="00:01.000" end="00:02.000" ttm:role="x-translation">Translated line</p>
      <p begin="00:01.000" end="00:02.000" ttm:role="x-roman">Romanized line</p>
    </div></body></tt>`)
    expect(parsed.map((l) => l.text)).toEqual(['Original line'])
  })

  it('inserts instrumental gaps for long silences', () => {
    const parsed = parseTtml(`<tt><body><div>
      <p begin="00:01.000" end="00:02.000">First</p>
      <p begin="00:10.000" end="00:11.000">Second</p>
    </div></body></tt>`)
    expect(parsed.map((l) => `${l.timeMs}:${l.text}`)).toEqual(['1000:First', '2000:', '10000:Second'])
  })

  it('parses TTML time formats', () => {
    expect(ttmlTime('00:05.100')).toBe(5100)
    expect(ttmlTime('01:02:03.500')).toBe(3_723_500)
    expect(ttmlTime('12.345s')).toBe(12345)
    expect(ttmlTime('12345ms')).toBe(12345)
    expect(ttmlTime('')).toBeNull()
    expect(ttmlTime('abc')).toBeNull()
  })
})

describe('Enhanced LRC (port of LyricsEngineTest.testEnhancedLrcParsing)', () => {
  const a2Lrc = `[00:10.20]<00:10.20>Caught <00:10.80>in <00:11.10>a <00:11.50>landslide
[00:15.00]<00:15.00>No <00:15.50>escape <00:16.00>from <00:16.80>reality`

  it('parses word-level timings', () => {
    const parsed = parseEnhancedLrc(a2Lrc)
    expect(parsed.filter((l) => l.text.length > 0).length).toBe(2)
    const first = parsed.find((l) => l.text.length > 0)!
    expect(first.timeMs).toBe(10200)
    expect(first.words?.length).toBe(4)
    expect(first.words?.[0]).toEqual({ startMs: 10200, endMs: 10800, text: 'Caught' })
    expect(first.text).toBe('Caught in a landslide')
    expect(first.words?.[3]).toEqual({ startMs: 11500, endMs: 15000, text: 'landslide' })
  })

  it('returns empty when no word stamps exist', () => {
    expect(parseEnhancedLrc('[00:10.00]plain line')).toEqual([])
  })
})

describe('Karaoke LRC (port of LyricsEngineTest.testKaraokeLrcParsing)', () => {
  const yrc = '[12000,4500](12000,500)Open (12500,400)your (12900,800)eyes'

  it('detects and parses karaoke lines', () => {
    expect(looksLikeKaraoke(yrc)).toBe(true)
    const parsed = parseKaraoke(yrc)
    const line = parsed.find((l) => l.text.length > 0)!
    expect(parsed.filter((l) => l.text.length > 0).length).toBe(1)
    expect(line.timeMs).toBe(12000)
    expect(line.text).toBe('Open your eyes')
    expect(line.words?.length).toBe(3)
    expect(line.words?.[0]).toEqual({ startMs: 12000, endMs: 12500, text: 'Open' })
    expect(line.sungUntilMs).toBe(16500)
  })

  it('supports LyricContent envelopes and suffix-style word timings', () => {
    const raw = 'LyricContent="[0,3000]Open(0,500) your(500,700) eyes(1200,600)"'
    expect(looksLikeKaraoke(raw)).toBe(true)
    const lines = parseKaraoke(raw)
    expect(lines[0].text).toBe('Open your eyes')
    expect(lines[0].words?.length).toBe(3)
  })
})

describe('ProviderLyrics auto-unwrap (port of LyricsEngineTest.testProviderLyricsAutoUnwrapAndParse)', () => {
  it('unwraps JSON envelopes and parses embedded LRC', () => {
    const jsonEnvelope = JSON.stringify({ status: 'success', data: { lyrics: '[00:04.00]First line\n[00:08.00]Second line' } })
    const parsed = parseProviderLyrics(jsonEnvelope)!
    expect(parsed).not.toBeNull()
    expect(parsed.some((l) => l.text === 'First line')).toBe(true)
    expect(parsed.some((l) => l.text === 'Second line')).toBe(true)
    expect(parsed.find((l) => l.text === 'First line')?.timeMs).toBe(4000)
  })

  it('unwraps fenced JSON and nested string JSON', () => {
    const fenced = '```json\n{"data":{"content":"[00:01.00]Hello"}}\n```'
    const lines = parseProviderLyrics(fenced)
    expect(lines?.[0].text).toBe('Hello')
    expect(unwrapProviderPayload('{"data":"{\\"lyrics\\":\\"[00:02.00]Nested\\"}"}')).toBe('[00:02.00]Nested')
  })

  it('returns null for error envelopes and HTML', () => {
    expect(unwrapProviderPayload(JSON.stringify({ isError: true, error: 'boom' }))).toBeNull()
    expect(parseProviderLyrics(JSON.stringify({ ok: false, error: 'nope' }))).toBeNull()
    expect(parseProviderLyrics('<html><body>not lyrics</body></html>')).toBeNull()
  })

  it('parses wrapped TTML and plain lyrics', () => {
    const wrappedTtml = JSON.stringify({ data: { ttml: '<tt><body><div><p begin="00:01.000" end="00:02.000">Hi</p></div></body></tt>' } })
    expect(parseProviderLyrics(wrappedTtml)?.[0].text).toBe('Hi')
    const plain = parseProviderLyrics('Just a plain line\nAnother plain line')
    expect(plain?.map((l) => l.text)).toEqual(['Just a plain line', 'Another plain line'])
    expect(plain?.[0].timeMs).toBe(0)
  })
})

describe('LRC parsing', () => {
  it('parses timestamps, multi-stamps and inline word stamps', () => {
    const lines = parseLrc('[00:10.00][00:40.00]Chorus line\n[00:20.500]Verse <00:20.600>with <00:21.000>words')
    // a leading gap at 0 is added because the first line starts at 10s
    expect(lines.map((l) => l.timeMs)).toEqual([0, 10000, 20500, 40000])
    expect(lines[1].text).toBe('Chorus line')
    expect(lines[2].words?.length).toBe(2)
    expect(lines[2].text).toBe('Verse with words')
  })

  it('adds a leading gap when the first line starts late', () => {
    const lines = parseLrc('[00:10.00]Line one\n[00:20.00]Line two')
    expect(lines[0]).toEqual({ timeMs: 0, text: '' })
    expect(lines[1].text).toBe('Line one')
  })

  it('drops short gaps but keeps long instrumental gaps', () => {
    const lines = parseLrc('[00:01.00]A\n[00:03.00]\n[00:05.00]B\n[00:20.00]\n[00:25.00]C')
    // the 3000 gap (2s) is dropped; the 20000 gap (5s) is kept
    expect(lines.map((l) => `${l.timeMs}:${l.text}`)).toEqual(['1000:A', '5000:B', '20000:', '25000:C'])
  })

  it('strips alignment marker', () => {
    const lines = parseLrc('[00:01.00]<R>Right aligned')
    expect(lines[0].text).toBe('Right aligned')
  })
})

describe('Background vocals (port of LyricsEngineTest.testBackgroundVocalsTrailingBracketExtraction)', () => {
  it('splits a trailing bracket into a background line', () => {
    const line: LyricsLine = { timeMs: 1000, text: "I'm foolishly patient (Foolishly patient)" }
    const result = withBackgroundVocals([line])
    expect(result.length).toBe(2)
    expect(result[0].text).toBe("I'm foolishly patient")
    expect(result[1].text).toBe("(Foolishly patient)")
    expect(result[1].isBackground).toBe(true)
  })

  it('splits word-synced lines at the bracket offset', () => {
    const line: LyricsLine = {
      timeMs: 0,
      text: 'Hello (world)',
      words: [
        { startMs: 0, endMs: 250, text: 'Hello' },
        { startMs: 300, endMs: 500, text: '(world)' }
      ]
    }
    const result = withBackgroundVocals([line])
    expect(result[0].text).toBe('Hello')
    expect(result[0].words?.length).toBe(1)
    expect(result[1].text).toBe('(world)')
    expect(result[1].timeMs).toBe(300)
  })

  it('leaves lines without trailing brackets untouched', () => {
    const lines: LyricsLine[] = [{ timeMs: 0, text: 'No bracket here' }, { timeMs: 500, text: '(starts with bracket)' }]
    expect(withBackgroundVocals(lines).length).toBe(2)
  })
})

describe('word run and timing helpers', () => {
  it('glues runs into words when whitespace marks boundaries', () => {
    const words = wordsFromRuns([
      { startMs: 0, endMs: 100, raw: 'Hel' },
      { startMs: 100, endMs: 200, raw: 'lo ' },
      { startMs: 300, endMs: 400, raw: 'world' }
    ])
    expect(words).toEqual([
      { startMs: 0, endMs: 200, text: 'Hello' },
      { startMs: 300, endMs: 400, text: 'world' }
    ])
  })
  it('explicit spacing uses whitespace in run text to split words', () => {
    const words = wordsFromRuns(
      [
        { startMs: 0, endMs: 100, raw: 'Hel' },
        { startMs: 100, endMs: 200, raw: 'lo ' },
        { startMs: 300, endMs: 400, raw: 'world' }
      ],
      true
    )
    expect(words.map((w) => w.text)).toEqual(['Hello', 'world'])
    const glued = wordsFromRuns(
      [
        { startMs: 0, endMs: 100, raw: 'Hel' },
        { startMs: 100, endMs: 200, raw: 'lo' }
      ],
      true
    )
    expect(glued.map((w) => w.text)).toEqual(['Hello'])
  })
  it('finds the active line with binary search', () => {
    const lines: LyricsLine[] = [
      { timeMs: 0, text: '' },
      { timeMs: 1000, text: 'a' },
      { timeMs: 5000, text: 'b' }
    ]
    expect(activeLineIndex(lines, 0)).toBe(0)
    expect(activeLineIndex(lines, 999)).toBe(0)
    expect(activeLineIndex(lines, 1000)).toBe(1)
    expect(activeLineIndex(lines, 4999)).toBe(1)
    expect(activeLineIndex(lines, 9000)).toBe(2)
    expect(activeLineIndex([], 100)).toBe(-1)
    expect(activeLineIndex(lines, -5)).toBe(-1)
  })
  it('reveals characters based on word timings', () => {
    const line: LyricsLine = {
      timeMs: 0,
      text: 'Hello world',
      words: [
        { startMs: 0, endMs: 500, text: 'Hello' },
        { startMs: 1000, endMs: 1500, text: 'world' }
      ]
    }
    expect(revealedChars(line, -1)).toBe(0)
    expect(revealedChars(line, 250)).toBeCloseTo(2.5)
    expect(revealedChars(line, 500)).toBe(5)
    expect(revealedChars(line, 600)).toBe(5)
    expect(revealedChars(line, 1000)).toBe(5)
    expect(revealedChars(line, 1250)).toBeCloseTo(8.5)
    expect(revealedChars(line, 2000)).toBe(11)
    expect(revealedChars({ timeMs: 1000, text: 'plain' }, 999)).toBe(0)
    expect(revealedChars({ timeMs: 1000, text: 'plain' }, 1000)).toBe(5)
  })
  it('computes known end and gaps', () => {
    const line: LyricsLine = { timeMs: 1000, text: 'a', words: [{ startMs: 1000, endMs: 1500, text: 'a' }] }
    expect(lineEndMs(line)).toBe(1500)
    const withGaps = withInstrumentalGaps([
      { timeMs: 1000, text: 'a', sungUntilMs: 2000 },
      { timeMs: 8000, text: 'b', sungUntilMs: 9000 }
    ])
    expect(withGaps.map((l) => l.timeMs)).toEqual([1000, 2000, 8000])
  })
  it('decodes HTML entities', () => {
    expect(decodeEntities('It&#39;s &amp; &quot;fine&quot; &#x27;ok&#x27;')).toBe("It's & \"fine\" 'ok'")
    expect(decodeEntities('unchanged')).toBe('unchanged')
  })
})

describe('Translation batching', () => {
  it('splits lines into batches under 3200 chars with markers', () => {
    const slots = Array.from({ length: 10 }, (_, i) => ({ originalIndex: i, text: 'x'.repeat(400), isHeader: false }))
    const batches = createTranslationBatches(slots)
    expect(batches.length).toBeGreaterThan(1)
    for (const b of batches) expect(b.payload.length).toBeLessThanOrEqual(3200)
    expect(batches[0].payload).toContain('\uE0000001\uE001')
  })

  it('translates lines and attaches translatedText via mocked HTTP', async () => {
    const calls: string[] = []
    const fakeFetch = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = String(init?.body ?? '')
      calls.push(body)
      const q = new URLSearchParams(body).get('q') ?? ''
      const lines = q.split(/\n\uE000\d{4}\uE001\n/)
      const translated = lines.map((l) => `T:${l}`).join('\n\uE0000001\uE001\n')
      return new Response(JSON.stringify([[ [translated, q, null, null, 1] ], null, 'en']), { status: 200, headers: { 'Content-Type': 'application/json' } })
    })
    vi.stubGlobal('fetch', fakeFetch)
    try {
      const lines: LyricsLine[] = [
        { timeMs: 0, text: 'First line' },
        { timeMs: 1000, text: 'Second line' },
        { timeMs: 2000, text: '' }
      ]
      const res = await translateLyrics(lines, 'hi')
      expect(res).not.toBeNull()
      expect(res?.sourceLanguage).toBe('en')
      expect(res?.lines[0].translatedText).toBe('T:First line')
      expect(res?.lines[1].translatedText).toBe('T:Second line')
      expect(res?.lines[2].translatedText).toBeNull()
      expect(calls.length).toBe(1)
      expect(calls[0]).toContain('tl=hi')
      expect(calls[0]).toContain('client=dict-chrome-ex')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('returns null when the HTTP call fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500 })))
    try {
      expect(await translateLyrics([{ timeMs: 0, text: 'Hello' }], 'hi')).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('Lyrics repository (priority, caching, sidecar)', () => {
  const originalProviders = { ...PROVIDERS }
  let tmpDir = ''

  beforeAll(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-lyrics-'))
    openDatabase(path.join(tmpDir, 'obsidian.db'))
  })
  afterAll(() => closeDatabase())
  beforeEach(() => {
    clearLyricsCaches()
    try {
      getDb().exec('DELETE FROM lyrics_cache')
    } catch {
      // ignore
    }
  })
  afterEach(() => {
    Object.assign(PROVIDERS, originalProviders)
    vi.restoreAllMocks()
  })

  const baseQuery = {
    videoId: 'test_vid',
    title: 'Test Song',
    artist: 'Test Artist',
    durationMs: 180000,
    isrc: 'USUG11904206',
    sources: ['LRC_RED', 'BETTER_LYRICS', 'LRCLIB'],
    order: ['LRC_RED', 'BETTER_LYRICS', 'LRCLIB']
  }

  it('prefers the word-synced result from a lower-priority provider when prioritizeSyllableSync is on', async () => {
    let lrcRedCalls = 0
    PROVIDERS.LRC_RED = async () => {
      lrcRedCalls++
      return [{ timeMs: 1000, text: 'line synced', sungUntilMs: 2000 }]
    }
    PROVIDERS.BETTER_LYRICS = async () => [{ timeMs: 1000, text: 'word synced', words: [{ startMs: 1000, endMs: 1200, text: 'word' }] }]
    PROVIDERS.LRCLIB = async () => null

    const res = await fetchLyrics({ ...baseQuery, prioritizeSyllableSync: true })
    expect(res.result?.source).toBe('BETTER_LYRICS')
    expect(res.result?.sourceLabel).toBe('BetterLyrics')
    expect(lrcRedCalls).toBe(1)
    expect(res.providerStates.find((s) => s.source === 'LRCLIB')?.state).toBe('empty')
  })

  it('returns the first timed result when prioritizeSyllableSync is off', async () => {
    PROVIDERS.LRC_RED = async () => [{ timeMs: 1000, text: 'line synced', sungUntilMs: 2000 }]
    PROVIDERS.BETTER_LYRICS = async () => [{ timeMs: 1000, text: 'word synced', words: [{ startMs: 1000, endMs: 1200, text: 'word' }] }]
    PROVIDERS.LRCLIB = async () => null
    const res = await fetchLyrics({ ...baseQuery, prioritizeSyllableSync: false })
    expect(res.result?.source).toBe('LRC_RED')
  })

  it('falls back to the first line-synced result when no word-synced result exists', async () => {
    PROVIDERS.LRC_RED = async () => null
    PROVIDERS.BETTER_LYRICS = async () => null
    PROVIDERS.LRCLIB = async () => [{ timeMs: 2000, text: 'lrclib line', sungUntilMs: 3000 }]
    const res = await fetchLyrics({ ...baseQuery, prioritizeSyllableSync: true })
    expect(res.result?.source).toBe('LRCLIB')
  })

  it('caches the result per videoId and serves it from cache next time', async () => {
    let calls = 0
    PROVIDERS.LRCLIB = async () => {
      calls++
      return [{ timeMs: 1000, text: 'cached line' }]
    }
    PROVIDERS.LRC_RED = async () => null
    PROVIDERS.BETTER_LYRICS = async () => null
    const first = await fetchLyrics({ ...baseQuery, prioritizeSyllableSync: false })
    expect(first.result?.source).toBe('LRCLIB')
    expect(first.result?.fromCache).toBeUndefined()
    expect(calls).toBe(1)
    const second = await fetchLyrics({ ...baseQuery, prioritizeSyllableSync: false })
    expect(second.result?.fromCache).toBe(true)
    expect(second.result?.source).toBe('LRCLIB')
    expect(calls).toBe(1)
  })

  it('forceSource skips the cache and calls only that provider', async () => {
    let redCalls = 0
    let lrclibCalls = 0
    PROVIDERS.LRC_RED = async () => {
      redCalls++
      return [{ timeMs: 500, text: 'red line' }]
    }
    PROVIDERS.LRCLIB = async () => {
      lrclibCalls++
      return [{ timeMs: 1000, text: 'lrclib line' }]
    }
    PROVIDERS.BETTER_LYRICS = async () => null
    const first = await fetchLyrics({ ...baseQuery, prioritizeSyllableSync: false }) // caches the LRC_RED result
    expect(first.result?.source).toBe('LRC_RED')
    expect(redCalls).toBe(1)
    // All providers start concurrently (like Android), so LRCLIB may have been queried already
    const lrclibBefore = lrclibCalls
    const forced = await fetchLyrics({ ...baseQuery, forceSource: 'LRCLIB' })
    expect(forced.result?.source).toBe('LRCLIB')
    expect(lrclibCalls).toBe(lrclibBefore + 1)
    expect(forced.result?.lines[0].text).toBe('lrclib line')
    expect(redCalls).toBe(1) // forceSource does not call other providers
  })

  it('reads a sidecar .lrc file for local tracks', async () => {
    const audioPath = path.join(tmpDir, 'song.mp3')
    fs.writeFileSync(audioPath, 'x')
    fs.writeFileSync(path.join(tmpDir, 'song.lrc'), '[00:01.00]Sidecar line\n[00:05.00]Second sidecar')
    const sidecar = readSidecarLyrics(audioPath)
    expect(sidecar?.map((l) => l.text)).toEqual(['Sidecar line', 'Second sidecar'])
    const res = await fetchLyrics({ ...baseQuery, videoId: 'local:abc', localPath: audioPath })
    expect(res.result?.source).toBe('LOCAL')
    expect(res.result?.sourceLabel).toBe('Local .lrc file')
    expect(res.result?.lines[0].text).toBe('Sidecar line')
    await fs.promises.rm(audioPath)
    await fs.promises.rm(path.join(tmpDir, 'song.lrc'))
  })

  it('returns an error when no provider is enabled', async () => {
    const res = await fetchLyrics({ ...baseQuery, sources: [] })
    expect(res.result).toBeNull()
    expect(res.error).toBe('No lyrics providers are enabled')
  })
})
