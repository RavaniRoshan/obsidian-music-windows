import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { StreamProxy } from '../../src/main/stream/StreamProxy'

const fixture = path.resolve(__dirname, '../fixtures/downloads/atmos.m4a')

describe('Dolby Atmos (E-AC-3) transcode proxy', () => {
  let upstream: http.Server
  let upstreamPort = 0
  let proxy: StreamProxy
  const data = fs.readFileSync(fixture)

  beforeAll(async () => {
    upstream = http.createServer((req, res) => {
      const range = req.headers.range
      if (range) {
        const m = /bytes=(\d+)-(\d*)/.exec(range)
        const start = Number(m?.[1] ?? 0)
        const end = m?.[2] ? Math.min(Number(m[2]), data.length - 1) : data.length - 1
        res.writeHead(206, {
          'Content-Type': 'audio/mp4',
          'Content-Range': `bytes ${start}-${end}/${data.length}`,
          'Content-Length': end - start + 1,
          'Accept-Ranges': 'bytes'
        })
        res.end(data.subarray(start, end + 1))
      } else {
        res.writeHead(200, { 'Content-Type': 'audio/mp4', 'Content-Length': data.length, 'Accept-Ranges': 'bytes' })
        res.end(data)
      }
    })
    await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', () => resolve()))
    const addr = upstream.address()
    upstreamPort = typeof addr === 'object' && addr ? addr.port : 0
    proxy = new StreamProxy()
    await proxy.start()
  })

  afterAll(async () => {
    await proxy.stop()
    await new Promise<void>((resolve) => upstream.close(() => resolve()))
  })

  async function readPartial(url: string, minBytes: number): Promise<{ status: number; contentType: string | null; head: Buffer; total: number }> {
    const res = await fetch(url, { headers: { Range: 'bytes=0-63' } })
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
    return { status: res.status, contentType: res.headers.get('content-type'), head, total: received }
  }

  it('transcodes an E-AC-3 5.1 stream to a playable WAV stream (RIFF/WAVE header + PCM data)', async () => {
    const token = proxy.registerTranscode(`http://127.0.0.1:${upstreamPort}/atmos.m4a`, {}, 'wav')
    const out = await readPartial(`${proxy.baseUrl}/audio/${token}`, 64_000)
    expect(out.status).toBe(200)
    expect(out.contentType).toBe('audio/wav')
    expect(out.head.subarray(0, 4).toString('ascii')).toBe('RIFF')
    expect(out.head.subarray(8, 12).toString('ascii')).toBe('WAVE')
    // WAVE fmt chunk: PCM (1) or extensible (0xFFFE), 2 channels, 44100/48000 Hz
    const formatTag = out.head.readUInt16LE(20)
    expect([1, 0xfffe]).toContain(formatTag)
    const channels = out.head.readUInt16LE(22)
    expect(channels).toBe(2)
    const sampleRate = out.head.readUInt32LE(24)
    expect(sampleRate).toBe(48000)
    expect(out.total).toBeGreaterThan(60_000)
    // Not all zeroes (actual PCM audio data)
    expect(out.head.subarray(44).some((b) => b !== 0)).toBe(true)
  })

  it('can transcode to MP3 as well', async () => {
    const token = proxy.registerTranscode(`http://127.0.0.1:${upstreamPort}/atmos.m4a`, {}, 'mp3')
    const out = await readPartial(`${proxy.baseUrl}/audio/${token}`, 32_000)
    expect(out.status).toBe(200)
    expect(out.contentType).toBe('audio/mpeg')
    expect(out.total).toBeGreaterThan(30_000)
    // Either an ID3 tag or an MPEG frame sync
    const isId3 = out.head.subarray(0, 3).toString('ascii') === 'ID3'
    const isMpegSync = out.head[0] === 0xff && (out.head[1] & 0xe0) === 0xe0
    expect(isId3 || isMpegSync).toBe(true)
  })

  it('returns 404 for released transcode tokens', async () => {
    const token = proxy.registerTranscode(`http://127.0.0.1:${upstreamPort}/atmos.m4a`, {}, 'wav')
    proxy.release(token)
    const res = await fetch(`${proxy.baseUrl}/audio/${token}`)
    expect(res.status).toBe(404)
  })
})
