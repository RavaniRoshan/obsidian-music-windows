import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { Readable } from 'node:stream'
import { log } from '../logging/logger'
import { getFfmpegPath } from '../downloads/TagWriter'
import { MONOCHROME_CHALLENGE_HTML } from '../sources/monochrome/MonochromeConstants'

const TAG = 'StreamProxy'

export interface RemoteEntry {
  kind: 'remote'
  url: string
  headers: Record<string, string>
  /** Optional extra query/headers reused when retrying. */
  createdAt: number
}

export interface FileEntry {
  kind: 'file'
  filePath: string
  mime: string
}

export interface TranscodeEntry {
  kind: 'transcode'
  url: string
  headers: Record<string, string>
  outputCodec: 'wav' | 'mp3'
  createdAt: number
}

export type StreamEntry = RemoteEntry | FileEntry | TranscodeEntry

const MIME_BY_EXT: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.mp4': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wav': 'audio/wav',
  '.webm': 'audio/webm',
  '.aiff': 'audio/aiff',
  '.aif': 'audio/aiff'
}

export function mimeForFilePath(filePath: string): string {
  return MIME_BY_EXT[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream'
}

export function parseRangeHeader(header: string | undefined, size: number): { start: number; end: number } | null {
  if (!header) return null
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!match) return null
  const [, rawStart, rawEnd] = match
  let start: number
  let end: number
  if (rawStart === '') {
    // suffix range: last N bytes
    const suffix = Number(rawEnd)
    if (!Number.isFinite(suffix) || suffix <= 0) return null
    start = Math.max(0, size - suffix)
    end = size - 1
  } else {
    start = Number(rawStart)
    end = rawEnd === '' ? size - 1 : Number(rawEnd)
  }
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null
  if (start < 0) start = 0
  if (end >= size) end = size - 1
  if (start > end || start >= size) return null
  return { start, end }
}

/**
 * Localhost HTTP proxy used by <audio> elements.
 *
 * It exists because Chromium cannot attach custom headers (User-Agent / Origin / Referer)
 * to media requests, and because same-origin proxying lets the Web Audio graph read the
 * stream. Handles Range requests so seeking works.
 */
export class StreamProxy {
  private server: http.Server | null = null
  private port = 0
  private readonly entries = new Map<string, StreamEntry>()

  async start(): Promise<number> {
    if (this.server) return this.port
    const server = http.createServer((req, res) => {
      this.handle(req, res).catch((error) => {
        log.error(TAG, `Unhandled error: ${error instanceof Error ? error.message : String(error)}`)
        if (!res.headersSent) res.writeHead(500)
        res.end()
      })
    })
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => resolve())
    })
    const address = server.address()
    this.port = typeof address === 'object' && address ? address.port : 0
    this.server = server
    log.info(TAG, `Listening on 127.0.0.1:${this.port}`)
    return this.port
  }

  getPort(): number {
    return this.port
  }

  get baseUrl(): string {
    return `http://127.0.0.1:${this.port}`
  }

  register(entry: StreamEntry): string {
    const token = crypto.randomBytes(24).toString('hex')
    this.entries.set(token, entry)
    return token
  }

  registerRemote(url: string, headers: Record<string, string> = {}): string {
    return this.register({ kind: 'remote', url, headers, createdAt: Date.now() })
  }

  registerFile(filePath: string): string {
    return this.register({ kind: 'file', filePath, mime: mimeForFilePath(filePath) })
  }

  /**
   * Registers a stream that Chromium cannot decode natively (e.g. Dolby Atmos E-AC-3).
   * The proxy pipes the upstream request through ffmpeg and serves a decodable WAV/MP3.
   */
  registerTranscode(url: string, headers: Record<string, string> = {}, outputCodec: 'wav' | 'mp3' = 'wav'): string {
    return this.register({ kind: 'transcode', url, headers, outputCodec, createdAt: Date.now() })
  }

  release(token: string): void {
    this.entries.delete(token)
  }

  releaseAll(): void {
    this.entries.clear()
  }

  get(token: string): StreamEntry | undefined {
    return this.entries.get(token)
  }

  async stop(): Promise<void> {
    const server = this.server
    this.server = null
    this.entries.clear()
    if (!server) return
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${this.port}`)
    if (url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: true }))
      return
    }
    if (url.pathname === '/challenge') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(MONOCHROME_CHALLENGE_HTML)
      return
    }
    const prefix = '/audio/'
    if (!url.pathname.startsWith(prefix)) {
      res.writeHead(404)
      res.end('not found')
      return
    }
    const token = url.pathname.slice(prefix.length)
    const entry = this.entries.get(token)
    if (!entry) {
      res.writeHead(404, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'unknown_stream' }))
      return
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405)
      res.end()
      return
    }
    if (entry.kind === 'file') {
      this.serveFile(req, res, entry)
    } else if (entry.kind === 'transcode') {
      this.serveTranscode(req, res, entry)
    } else {
      await this.serveRemote(req, res, entry)
    }
  }

  /**
   * Runs ffmpeg to decode an upstream stream into WAV PCM (default) or MP3.
   * The response is a live chunked stream without Content-Length: playback works,
   * but seeking is not supported for transcoded streams.
   */
  private serveTranscode(req: http.IncomingMessage, res: http.ServerResponse, entry: TranscodeEntry): void {
    const headerLines = Object.entries(entry.headers)
      .filter(([k, v]) => k && v)
      .map(([k, v]) => `${k}: ${v}\r\n`)
      .join('')
    const args: string[] = ['-hide_banner', '-loglevel', 'error']
    if (headerLines) args.push('-headers', headerLines)
    args.push('-i', entry.url, '-vn')
    if (entry.outputCodec === 'mp3') {
      args.push('-f', 'mp3', '-b:a', '320k', 'pipe:1')
    } else {
      args.push('-f', 'wav', '-ac', '2', '-acodec', 'pcm_s16le', 'pipe:1')
    }
    const headers = {
      'Content-Type': entry.outputCodec === 'mp3' ? 'audio/mpeg' : 'audio/wav',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges'
    }
    if (req.method === 'HEAD') {
      res.writeHead(200, headers).end()
      return
    }

    const child = spawn(getFfmpegPath(), args, { windowsHide: true })
    const finish = (): void => {
      if (res.destroyed || res.writableEnded) return
      if (!res.headersSent) {
        const { 'Content-Type': _contentType, ...corsHeaders } = headers
        res.writeHead(502, corsHeaders)
      }
      res.end()
    }
    let stderr = ''
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      if (stderr.length < 2000) stderr += chunk
    })
    child.stdout.once('data', () => res.writeHead(200, headers))
    child.stdout.pipe(res, { end: false })
    child.on('error', (error) => {
      log.warn(TAG, `ffmpeg transcode failed to start: ${error.message}`)
      finish()
    })
    child.on('close', (code, signal) => {
      if (!res.destroyed && (signal || code !== 0)) {
        log.warn(TAG, `ffmpeg transcode exited ${signal ?? code}: ${stderr.trim().slice(0, 200)}`)
      }
      finish()
    })
    res.once('close', () => {
      if (!res.writableFinished && !child.killed) child.kill()
    })
  }

  private serveFile(req: http.IncomingMessage, res: http.ServerResponse, entry: FileEntry): void {
    let stat: fs.Stats
    try {
      stat = fs.statSync(entry.filePath)
    } catch {
      res.writeHead(404, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'file_not_found' }))
      return
    }
    const total = stat.size
    const range = parseRangeHeader(req.headers.range, total)
    const headers: Record<string, string | number> = {
      'Content-Type': entry.mime,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges'
    }
    if (range) {
      headers['Content-Range'] = `bytes ${range.start}-${range.end}/${total}`
      headers['Content-Length'] = range.end - range.start + 1
      res.writeHead(206, headers)
      if (req.method === 'HEAD') {
        res.end()
        return
      }
      fs.createReadStream(entry.filePath, { start: range.start, end: range.end }).pipe(res)
    } else {
      headers['Content-Length'] = total
      res.writeHead(200, headers)
      if (req.method === 'HEAD') {
        res.end()
        return
      }
      fs.createReadStream(entry.filePath).pipe(res)
    }
  }

  private async serveRemote(req: http.IncomingMessage, res: http.ServerResponse, entry: RemoteEntry): Promise<void> {
    const timeoutMs = 25_000
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const upstreamHeaders: Record<string, string> = { ...entry.headers }
      const range = req.headers.range
      if (range) upstreamHeaders['Range'] = range
      if (!upstreamHeaders['User-Agent']) {
        upstreamHeaders['User-Agent'] = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ObsidianMusic/3.6.0'
      }
      const upstream = await fetch(entry.url, {
        method: req.method === 'HEAD' ? 'HEAD' : 'GET',
        headers: upstreamHeaders,
        redirect: 'follow',
        signal: controller.signal
      })
      const status = upstream.status
      if (!upstream.ok && status !== 206) {
        log.warn(TAG, `Upstream HTTP ${status} for host ${safeHost(entry.url)}`)
        res.writeHead(502, {
          'Content-Type': 'application/json',
          'X-Upstream-Status': String(status),
          'Access-Control-Allow-Origin': '*'
        })
        res.end(JSON.stringify({ error: 'upstream_error', upstreamStatus: status }))
        return
      }
      const headers: Record<string, string> = {
        'Content-Type': upstream.headers.get('content-type') ?? 'audio/mpeg',
        'Accept-Ranges': upstream.headers.get('accept-ranges') ?? 'bytes',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges'
      }
      const contentRange = upstream.headers.get('content-range')
      if (contentRange) headers['Content-Range'] = contentRange
      const contentLength = upstream.headers.get('content-length')
      if (contentLength) headers['Content-Length'] = contentLength
      res.writeHead(status, headers)
      if (req.method === 'HEAD' || !upstream.body) {
        res.end()
        return
      }
      const nodeStream = Readable.fromWeb(upstream.body as unknown as import('node:stream/web').ReadableStream)
      nodeStream.on('error', () => {
        res.destroy()
      })
      req.on('close', () => {
        nodeStream.destroy()
      })
      nodeStream.pipe(res)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      log.warn(TAG, `Upstream fetch failed for host ${safeHost(entry.url)}: ${message}`)
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: 'upstream_fetch_failed' }))
      } else {
        res.destroy()
      }
    } finally {
      clearTimeout(timer)
    }
  }
}

function safeHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).host
  } catch {
    return 'invalid-url'
  }
}

export const streamProxy = new StreamProxy()
