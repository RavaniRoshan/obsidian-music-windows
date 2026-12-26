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

/** Locates ffmpeg: explicit override, bundled ffmpeg-static, then system ffmpeg. */
export function getFfmpegPath(): string {
  const configured = process.env.OBSIDIAN_FFMPEG_PATH?.trim()
  if (configured) return configured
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

/**
 * Parses the stderr of `ffmpeg -hide_banner -i <file>` into an ffprobe-like JSON string
 * (`{ format: { format_name, duration, tags }, streams: [{ codec_type, codec_name, tags }] }`).
 * Used when ffprobe is not available next to the ffmpeg binary.
 */
export function parseFfmpegInputOutput(stderr: string): string {
  const text = stderr ?? ''
  const formatMatch = /Input #0,\s*(.+?),\s*from /.exec(text)
  const formatName = formatMatch ? formatMatch[1].trim() : ''
  const durationMatch = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text)
  const duration = durationMatch
    ? Number(durationMatch[1]) * 3600 + Number(durationMatch[2]) * 60 + Number(durationMatch[3])
    : undefined

  const formatTags: Record<string, string> = {}
  const streams: { codec_type: string; codec_name: string; tags: Record<string, string> }[] = []
  let currentStream: number | null = null
  let metadataOwner: 'format' | number | null = null
  for (const rawLine of text.split(/\r?\n/)) {
    const streamMatch = /^\s*Stream #0:\d+(?:\[0x[0-9a-fA-F]+\])?(?:\([^)]*\))?:\s*(Audio|Video|Subtitle|Data):\s*([A-Za-z0-9_]+)/.exec(rawLine)
    if (streamMatch) {
      streams.push({ codec_type: streamMatch[1].toLowerCase(), codec_name: streamMatch[2], tags: {} })
      currentStream = streams.length - 1
      metadataOwner = null
      continue
    }
    if (/^\s*Metadata:\s*$/.test(rawLine)) {
      metadataOwner = currentStream === null ? 'format' : currentStream
      continue
    }
    if (metadataOwner !== null) {
      const kv = /^\s+([^:]+?)\s*:\s?(.*)$/.exec(rawLine)
      if (kv) {
        const key = kv[1].trim()
        const value = kv[2].trim()
        if (metadataOwner === 'format') formatTags[key] = value
        else streams[metadataOwner].tags[key] = value
        continue
      }
      if (rawLine.trim() !== '') metadataOwner = null
    }
  }
  return JSON.stringify({
    format: { format_name: formatName, duration, tags: formatTags },
    streams
  })
}

function runCapture(binary: string, args: string[], timeoutMs: number = 60_000): Promise<string> {
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(binary, args, { windowsHide: true })
    } catch {
      resolve('')
      return
    }
    let stdout = ''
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
    child.stdout?.on('data', (d) => (stdout += String(d)))
    child.stderr?.on('data', (d) => (stderr += String(d)))
    child.on('error', () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve('')
    })
    child.on('close', () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(stdout || stderr)
    })
  })
}

/**
 * Returns ffprobe-style JSON for a media file.
 * Uses a sibling/system ffprobe when available and falls back to parsing `ffmpeg -i` output
 * (the bundled ffmpeg-static binary has no ffprobe sibling).
 */
export async function probeWithFfmpeg(filePath: string): Promise<string> {
  const ffmpeg = getFfmpegPath()
  const ffprobe = path.join(path.dirname(ffmpeg), process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe')
  if (fs.existsSync(ffprobe)) {
    const out = await runCapture(ffprobe, [
      '-v', 'error', '-show_entries', 'format=format_name,duration:format_tags:stream=codec_name,codec_type:stream_tags', '-of', 'json', filePath
    ])
    if (out.trim()) return out
  }
  // Try system ffprobe before falling back to ffmpeg -i
  const systemProbe = await runCapture('ffprobe', [
    '-v', 'error', '-show_entries', 'format=format_name,duration:format_tags:stream=codec_name,codec_type:stream_tags', '-of', 'json', filePath
  ])
  if (systemProbe.trim()) return systemProbe
  const ffmpegOut = await runCapture(ffmpeg, ['-hide_banner', '-i', filePath])
  return parseFfmpegInputOutput(ffmpegOut)
}
