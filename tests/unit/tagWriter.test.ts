import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const mockApp = vi.hoisted(() => ({ dataDir: '' }))
vi.mock('electron', () => ({
  app: { getPath: () => mockApp.dataDir, isPackaged: false }
}))

import { buildFfmpegTagArgs, embedTags, getFfmpegPath, parseFfmpegInputOutput, probeWithFfmpeg } from '../../src/main/downloads/TagWriter'
import { spawnSync } from 'node:child_process'

const FIXTURES = path.resolve(__dirname, '../fixtures')
let workDir = ''

beforeAll(() => {
  workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-tag-'))
})

afterAll(() => {
  try {
    fs.rmSync(workDir, { recursive: true, force: true })
  } catch {
    // ignore
  }
})

interface ProbeJson {
  streams?: { codec_type?: string; codec_name?: string; tags?: Record<string, string> }[]
  format?: { format_name?: string; tags?: Record<string, string> }
}

async function probe(file: string): Promise<ProbeJson> {
  const raw = await probeWithFfmpeg(file)
  return JSON.parse(raw) as ProbeJson
}

describe('TagWriter', () => {
  it('resolves the bundled ffmpeg binary', () => {
    const p = getFfmpegPath()
    expect(fs.existsSync(p)).toBe(true)
    expect(p.toLowerCase()).toContain('ffmpeg')
  })

  it('builds ffmpeg args with metadata, artwork and container flags', () => {
    const meta = {
      title: 'Title X',
      artist: 'Artist X',
      album: 'Album X',
      albumArtist: 'Album Artist X',
      date: '2026',
      track: 3,
      disc: 1,
      genre: 'Rock',
      comment: 'A comment',
      lyrics: '[00:00.00]Line one'
    }
    const mp3Args = buildFfmpegTagArgs('in.mp3', 'out.mp3', meta, 'cover.jpg', 'mp3')
    expect(mp3Args).toContain('-c:a')
    expect(mp3Args).toContain('copy')
    expect(mp3Args).toContain('attached_pic')
    expect(mp3Args).toContain('title=Title X')
    expect(mp3Args).toContain('lyrics=[00:00.00]Line one')
    expect(mp3Args).toContain('-id3v2_version')
    expect(mp3Args[mp3Args.length - 1]).toBe('out.mp3')

    const opusArgs = buildFfmpegTagArgs('in.webm', 'out.opus', meta, null, 'opus')
    expect(opusArgs).toContain('-f')
    expect(opusArgs).toContain('ogg')
    expect(opusArgs).not.toContain('attached_pic')
  })

  it('embeds tags + cover into MP3 and the result is readable by ffprobe', async () => {
    const out = path.join(workDir, 'tagged.mp3')
    const res = await embedTags(path.join(FIXTURES, 'audio', 'Tone One.mp3'), out, { title: 'Tagged MP3', artist: 'Artist X', album: 'Album X', albumArtist: 'Artist X', date: '2026', track: 4, disc: 1, genre: 'Rock', lyrics: '[00:01.00]hello' }, path.join(FIXTURES, 'downloads', 'cover.jpg'))
    expect(res.ok).toBe(true)
    expect(res.usedArtwork).toBe(true)
    const info = await probe(out)
    expect(info.format?.tags?.title).toBe('Tagged MP3')
    expect(info.format?.tags?.artist).toBe('Artist X')
    expect(info.format?.tags?.album).toBe('Album X')
    expect(info.format?.tags?.lyrics).toBe('[00:01.00]hello')
    expect(info.streams?.some((s) => s.codec_type === 'video' && s.codec_name === 'mjpeg')).toBe(true)
  })

  it('embeds tags + cover into FLAC', async () => {
    const out = path.join(workDir, 'tagged.flac')
    const res = await embedTags(path.join(FIXTURES, 'audio', 'Tone Two.flac'), out, { title: 'Tagged FLAC', artist: 'Artist X', album: 'Album X', albumArtist: 'Artist X', date: '2026', track: 2, lyrics: '[00:01.00]hola' }, path.join(FIXTURES, 'downloads', 'cover.jpg'))
    expect(res.ok).toBe(true)
    expect(res.usedArtwork).toBe(true)
    const info = await probe(out)
    expect(info.format?.tags?.title).toBe('Tagged FLAC')
    expect(info.format?.tags?.artist).toBe('Artist X')
    expect(info.format?.tags?.lyrics).toBe('[00:01.00]hola')
    expect(info.streams?.some((s) => s.codec_type === 'video' && s.codec_name === 'mjpeg')).toBe(true)
    expect(info.streams?.some((s) => s.codec_name === 'flac')).toBe(true)
  })

  it('embeds tags + cover into M4A', async () => {
    const out = path.join(workDir, 'tagged.m4a')
    const res = await embedTags(path.join(FIXTURES, 'audio', 'Tone Four.m4a'), out, { title: 'Tagged M4A', artist: 'Artist X', album: 'Album X', albumArtist: 'Artist X', date: '2026', track: 1 }, path.join(FIXTURES, 'downloads', 'cover.jpg'))
    expect(res.ok).toBe(true)
    expect(res.usedArtwork).toBe(true)
    const info = await probe(out)
    expect(info.format?.tags?.title).toBe('Tagged M4A')
    expect(info.format?.tags?.artist).toBe('Artist X')
    expect(info.streams?.some((s) => s.codec_type === 'video')).toBe(true)
  })

  it('remuxes WebM/Opus to Ogg/Opus and falls back to no artwork', async () => {
    const out = path.join(workDir, 'tagged.opus')
    const res = await embedTags(path.join(FIXTURES, 'downloads', 'source.webm'), out, { title: 'Tagged Opus', artist: 'Artist X', album: 'Album X', albumArtist: 'Artist X' }, path.join(FIXTURES, 'downloads', 'cover.jpg'))
    expect(res.ok).toBe(true)
    expect(res.usedArtwork).toBe(false)
    const info = await probe(out)
    expect(info.streams?.some((s) => s.codec_name === 'opus')).toBe(true)
    const tagsText = JSON.stringify(info)
    expect(tagsText).toContain('Tagged Opus')
    expect(tagsText).toContain('Artist X')
    expect(info.format?.format_name ?? '').toContain('ogg')
  })

  it('reports failure for a missing input file', async () => {
    const out = path.join(workDir, 'missing-out.mp3')
    const res = await embedTags(path.join(workDir, 'does-not-exist.mp3'), out, { title: 'X' }, null)
    expect(res.ok).toBe(false)
    expect(res.error).toBeTruthy()
  })

  it('parses ffmpeg -i output into ffprobe-style JSON (fallback when ffprobe is absent)', async () => {
    const outFlac = path.join(workDir, 'fallback.flac')
    const res = await embedTags(path.join(FIXTURES, 'audio', 'Tone Two.flac'), outFlac, { title: 'Fallback FLAC', artist: 'Artist X', album: 'Album X', lyrics: '[00:02.00]fallback lyric' }, path.join(FIXTURES, 'downloads', 'cover.jpg'))
    expect(res.ok).toBe(true)
    const ffmpegOut = spawnSync(getFfmpegPath(), ['-hide_banner', '-i', outFlac], { encoding: 'utf8' })
    const parsed = JSON.parse(parseFfmpegInputOutput(ffmpegOut.stderr)) as { format?: { format_name?: string; tags?: Record<string, string> }; streams?: { codec_type?: string; codec_name?: string; tags?: Record<string, string> }[] }
    expect(parsed.format?.format_name).toBe('flac')
    expect(parsed.format?.tags?.title).toBe('Fallback FLAC')
    expect(parsed.format?.tags?.artist).toBe('Artist X')
    expect(parsed.format?.tags?.lyrics).toBe('[00:02.00]fallback lyric')
    expect(parsed.streams?.some((x) => x.codec_type === 'audio' && x.codec_name === 'flac')).toBe(true)
    expect(parsed.streams?.some((x) => x.codec_type === 'video' && x.codec_name === 'mjpeg')).toBe(true)

    // Opus: tags live on the audio stream, format is ogg
    const outOpus = path.join(workDir, 'fallback.opus')
    const resOpus = await embedTags(path.join(FIXTURES, 'downloads', 'source.webm'), outOpus, { title: 'Fallback Opus', artist: 'Artist X' }, null)
    expect(resOpus.ok).toBe(true)
    const opusOut = spawnSync(getFfmpegPath(), ['-hide_banner', '-i', outOpus], { encoding: 'utf8' })
    const parsedOpus = JSON.parse(parseFfmpegInputOutput(opusOut.stderr)) as { format?: { format_name?: string }; streams?: { codec_name?: string; tags?: Record<string, string> }[] }
    expect(parsedOpus.format?.format_name).toBe('ogg')
    expect(parsedOpus.streams?.some((x) => x.codec_name === 'opus')).toBe(true)
    expect(JSON.stringify(parsedOpus)).toContain('Fallback Opus')
  })
})
