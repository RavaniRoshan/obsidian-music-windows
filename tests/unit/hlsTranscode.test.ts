import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { StreamProxy } from '../../src/main/stream/StreamProxy'

const ffmpegStatic = path.resolve(__dirname, '../../node_modules/ffmpeg-static/ffmpeg.exe')
const FFMpeg = process.env.OBSIDIAN_FFMPEG_PATH ?? (fs.existsSync(ffmpegStatic) ? ffmpegStatic : 'ffmpeg')
// Windows exercises MPEG-TS. The bundled Linux ffmpeg 7.0.2 crashes on audio-only TS.
const hlsSegments = process.platform === 'win32' ? [] : ['-hls_segment_type', 'fmp4']

function serveStatic(root: string): Promise<{ server: http.Server; port: number }> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      const filePath = path.join(root, decodeURIComponent(url.pathname))
      if (!filePath.startsWith(root) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404)
        res.end('not found')
        return
      }
      const data = fs.readFileSync(filePath)
      const ext = path.extname(filePath).toLowerCase()
      const type = ext === '.m3u8' ? 'application/vnd.apple.mpegurl' : ext === '.mpd' ? 'application/dash+xml' : ext === '.ts' ? 'video/mp2t' : ext === '.m4s' ? 'audio/iso.segment' : 'application/octet-stream'
      const range = req.headers.range
      if (range) {
        const m = /bytes=(\d+)-(\d*)/.exec(range)
        const start = Number(m?.[1] ?? 0)
        const end = m?.[2] ? Math.min(Number(m[2]), data.length - 1) : data.length - 1
        res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${data.length}`, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes' })
        res.end(data.subarray(start, end + 1))
      } else {
        res.writeHead(200, { 'Content-Type': type, 'Content-Length': data.length, 'Accept-Ranges': 'bytes' })
        res.end(data)
      }
    })
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      resolve({ server, port: typeof addr === 'object' && addr ? addr.port : 0 })
    })
  })
}

describe('HLS / DASH playback via ffmpeg transcode proxy', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-hls-'))
  const hlsDir = path.join(tmpDir, 'hls')
  const dashDir = path.join(tmpDir, 'dash')
  fs.mkdirSync(hlsDir, { recursive: true })
  fs.mkdirSync(dashDir, { recursive: true })
  let server: http.Server
  let port = 0
  let proxy: StreamProxy

  beforeAll(async () => {
    const hls = spawnSync(
      FFMpeg,
      ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-c:a', 'aac', '-b:a', '128k',
        '-f', 'hls', ...hlsSegments, '-hls_time', '2', '-hls_list_size', '0', path.join(hlsDir, 'index.m3u8')],
      { encoding: 'utf8' }
    )
    if (hls.status !== 0) throw new Error('HLS generation failed: ' + hls.stderr)
    // ffmpeg's DASH muxer writes segments relative to the process CWD, so run it inside dashDir
    const dash = spawnSync(
      FFMpeg,
      ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-c:a', 'aac', '-b:a', '128k',
        '-f', 'dash', '-seg_duration', '2', 'manifest.mpd'],
      { encoding: 'utf8', cwd: dashDir }
    )
    if (dash.status !== 0) throw new Error('DASH generation failed: ' + dash.stderr)
    const started = await serveStatic(tmpDir)
    server = started.server
    port = started.port
    proxy = new StreamProxy()
    await proxy.start()
  })

  afterAll(async () => {
    await proxy.stop()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    } catch {
      // ignore
    }
  })

  async function readPrefix(url: string, minBytes: number): Promise<{ status: number; contentType: string | null; head: Buffer; received: number }> {
    const res = await fetch(url)
    const reader = res.body!.getReader()
    let received = 0
    let head = Buffer.alloc(0)
    while (received < minBytes) {
      const { done, value } = await reader.read()
      if (done) break
      const chunk = Buffer.from(value)
      if (head.length < 64) head = Buffer.concat([head, chunk]).subarray(0, 64)
      received += chunk.length
    }
    await reader.cancel().catch(() => undefined)
    return { status: res.status, contentType: res.headers.get('content-type'), head, received }
  }

  it('decodes an HLS (.m3u8) stream into playable WAV', async () => {
    const token = proxy.registerTranscode(`http://127.0.0.1:${port}/hls/index.m3u8`, {}, 'wav')
    const out = await readPrefix(`${proxy.baseUrl}/audio/${token}`, 64_000)
    expect(out.status).toBe(200)
    expect(out.contentType).toBe('audio/wav')
    expect(out.head.subarray(0, 4).toString('ascii')).toBe('RIFF')
    expect(out.head.subarray(8, 12).toString('ascii')).toBe('WAVE')
    expect(out.head.readUInt32LE(24)).toBe(44100) // sine default sample rate
    expect(out.head.readUInt16LE(22)).toBe(2)
    expect(out.received).toBeGreaterThan(60_000)
    expect(out.head.subarray(44).some((b) => b !== 0)).toBe(true)
  })

  it('reports failure when ffmpeg cannot open a manifest', async () => {
    const token = proxy.registerTranscode(`http://127.0.0.1:${port}/missing.m3u8`)
    const response = await fetch(`${proxy.baseUrl}/audio/${token}`)
    expect(response.status).toBe(502)
    await response.arrayBuffer()
  })

  it('decodes a DASH (.mpd) stream into playable WAV', async () => {
    const token = proxy.registerTranscode(`http://127.0.0.1:${port}/dash/manifest.mpd`, {}, 'wav')
    const out = await readPrefix(`${proxy.baseUrl}/audio/${token}`, 64_000)
    expect(out.status).toBe(200)
    expect(out.contentType).toBe('audio/wav')
    expect(out.head.subarray(0, 4).toString('ascii')).toBe('RIFF')
    expect(out.head.subarray(8, 12).toString('ascii')).toBe('WAVE')
    expect(out.received).toBeGreaterThan(60_000)
  })
})
