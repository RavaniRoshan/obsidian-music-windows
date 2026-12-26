import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import ffmpegStatic from 'ffmpeg-static'
import { log } from '../logging/logger'

const TAG = 'TagWriter'

export interface TagMetadata {
  title?: string | null
  artist?: string | null
  album?: string | null
  albumArtist?: string | null
  date?: string | null
  track?: number | null
  disc?: number | null
  genre?: string | null
  comment?: string | null
  lyrics?: string | null
}

export interface TagEmbedResult {
  ok: boolean
  usedArtwork: boolean
  error?: string
}

let cachedFfmpegPath: string | null = null

/** Locates ffmpeg: bundled ffmpeg-static (unpacked from asar) → system ffmpeg. */
export function getFfmpegPath(): string {
  if (cachedFfmpegPath) return cachedFfmpegPath
  try {
    let candidate: string | null = ffmpegStatic
    if (candidate && app && app.isPackaged) {
      candidate = candidate.replace('app.asar', 'app.asar.unpacked')
    }
    if (candidate && fs.existsSync(candidate)) {
      cachedFfmpegPath = candidate
      return candidate
    }
  } catch {
    // fall through to system ffmpeg
  }
  cachedFfmpegPath = 'ffmpeg'
  return 'ffmpeg'
}

export function runFfmpeg(args: string[], timeoutMs: number = 180_000): Promise<{ code: number | null; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(getFfmpegPath(), args, { windowsHide: true })
    let stderr = ''
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      try {
        child.kill()
      } catch {
        // ignore
      }
    }, timeoutMs)
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      if (stderr.length < 8000) stderr += chunk
    })
    child.on('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ code: -1, stderr: error.message })
    })
    child.on('close', (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ code, stderr })
    })
  })
}

function cleanValue(value: string | null | undefined): string {
  return (value ?? '').replace(/\0/g, '').replace(/\r\n/g, '\n').trim()
}

/**
 * Builds the ffmpeg argument list used to copy the audio stream into `outputPath`
 * while attaching title/artist/album/date/track/disc/genre/comment/lyrics tags and (optionally)
 * embedded cover art as an attached picture.
 */
export function buildFfmpegTagArgs(
  inputPath: string,
  outputOutputPath: string,
  meta: TagMetadata,
  artworkPath: string | null,
  outputExt: string
): string[] {
  const ext = outputExt.toLowerCase().replace('.', '')
  const args: string[] = ['-hide_banner', '-loglevel', 'error', '-y', '-i', inputPath]
  if (artworkPath) {
    args.push('-i', artworkPath)
  }
  args.push('-map', '0:a')
  if (artworkPath) {
    args.push('-map', '1:v', '-c:v', 'copy', '-disposition:v:0', 'attached_pic')
  }
  args.push('-c:a', 'copy')

  const add = (key: string, value: string | null | undefined): void => {
    const v = cleanValue(value)
    if (!v) return
    args.push('-metadata', `${key}=${v}`)
  }
  add('title', meta.title)
  add('artist', meta.artist)
  add('album', meta.album)
  add('album_artist', meta.albumArtist || meta.artist)
  add('date', meta.date)
  if (meta.track && meta.track > 0) add('track', String(meta.track))
  if (meta.disc && meta.disc > 0) add('disc', String(meta.disc))
  add('genre', meta.genre)
  add('comment', meta.comment)
  add('lyrics', meta.lyrics)

  if (artworkPath) {
    args.push('-metadata:s:v:0', 'title=Album cover', '-metadata:s:v:0', 'comment=Cover (front)')
  }
  if (ext === 'mp3') {
    args.push('-id3v2_version', '3')
  }
  const muxer = muxerForExtension(ext)
  if (muxer) {
    args.push('-f', muxer)
  }
  args.push(outputOutputPath)
  return args
}

/** Explicit ffmpeg muxer for each output extension (needed when the temp file name has no audio extension). */
export function muxerForExtension(ext: string): string | null {
  const e = (ext ?? '').toLowerCase().replace('.', '')
  switch (e) {
    case 'mp3':
      return 'mp3'
    case 'flac':
      return 'flac'
    case 'm4a':
    case 'mp4':
    case 'aac':
    case 'alac':
      return 'ipod'
    case 'ogg':
    case 'opus':
      return 'ogg'
    case 'wav':
      return 'wav'
    case 'aiff':
    case 'aif':
      return 'aiff'
    case 'webm':
      return 'webm'
    default:
      return null
  }
}

/**
 * Embeds tags + cover art into an audio file by remuxing it with ffmpeg (`-c copy`, no re-encode).
 * Falls back to tagging without artwork when the container doesn't support attached pictures (Ogg/Opus).
 */
export async function embedTags(
  inputPath: string,
  outputPath: string,
  meta: TagMetadata,
  artworkPath: string | null
): Promise<TagEmbedResult> {
  const ext = path.extname(outputPath).toLowerCase().replace('.', '') || 'mp3'
  const args = buildFfmpegTagArgs(inputPath, outputPath, meta, artworkPath, ext)
  let result = await runFfmpeg(args)
  if (result.code === 0 && fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0) {
    return { ok: true, usedArtwork: !!artworkPath }
  }
  if (artworkPath) {
    log.warn(TAG, `Tagging with artwork failed for ${path.basename(outputPath)}; retrying without artwork: ${result.stderr.slice(0, 200)}`)
    const argsNoArt = buildFfmpegTagArgs(inputPath, outputPath, meta, null, ext)
    result = await runFfmpeg(argsNoArt)
    if (result.code === 0 && fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0) {
      return { ok: true, usedArtwork: false }
    }
  }
  log.warn(TAG, `ffmpeg tagging failed for ${path.basename(outputPath)}: ${result.stderr.slice(0, 300)}`)
  return { ok: false, usedArtwork: false, error: result.stderr.slice(0, 300) }
}

/** Runs ffprobe (via ffmpeg's sibling or system ffprobe path) — used by tests/diagnostics. */
export async function probeWithFfmpeg(filePath: string): Promise<string> {
  const ffmpeg = getFfmpegPath()
  const ffprobe = path.join(path.dirname(ffmpeg), process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe')
  const binary = fs.existsSync(ffprobe) ? ffprobe : 'ffprobe'
  return await new Promise((resolve) => {
    const child = spawn(binary, ['-v', 'error', '-show_entries', 'format=format_name,duration:format_tags:stream=codec_name,codec_type:stream_tags', '-of', 'json', filePath], { windowsHide: true })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += String(d)))
    child.stderr.on('data', (d) => (stderr += String(d)))
    child.on('error', (e) => resolve(JSON.stringify({ error: e.message })))
    child.on('close', () => resolve(stdout || stderr))
  })
}
