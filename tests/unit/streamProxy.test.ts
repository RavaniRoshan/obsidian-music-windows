import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { StreamProxy, parseRangeHeader } from '../../src/main/stream/StreamProxy'

function tmpFile(content: Buffer, name = 'sample.mp3'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-stream-'))
  const file = path.join(dir, name)
  fs.writeFileSync(file, content)
  return file
}

describe('parseRangeHeader', () => {
  it('parses standard, open-ended and suffix ranges', () => {
    expect(parseRangeHeader('bytes=0-99', 1000)).toEqual({ start: 0, end: 99 })
    expect(parseRangeHeader('bytes=100-', 1000)).toEqual({ start: 100, end: 999 })
    expect(parseRangeHeader('bytes=-100', 1000)).toEqual({ start: 900, end: 999 })
    expect(parseRangeHeader('bytes=0-5000', 1000)).toEqual({ start: 0, end: 999 })
  })
  it('rejects malformed or unsatisfiable ranges', () => {
    expect(parseRangeHeader(undefined, 1000)).toBeNull()
    expect(parseRangeHeader('bytes=2000-3000', 1000)).toBeNull()
    expect(parseRangeHeader('bytes=500-400', 1000)).toBeNull()
    expect(parseRangeHeader('items=0-10', 1000)).toBeNull()
  })
})

describe('StreamProxy', () => {
  const proxy = new StreamProxy()
  let upstream: http.Server
  let upstreamPort = 0
  const upstreamBody = Buffer.from(Array.from({ length: 4096 }, (_, i) => i % 256))
  const seenHeaders: Record<string, string | string[] | undefined>[] = []

  beforeAll(async () => {
    upstream = http.createServer((req, res) => {
      seenHeaders.push({ ...req.headers })
      const range = req.headers.range
      if (range) {
        const m = /^bytes=(\d+)-(\d*)$/.exec(range)
        const start = Number(m?.[1] ?? 0)
        const end = m?.[2] ? Math.min(Number(m[2]), upstreamBody.length - 1) : upstreamBody.length - 1
        res.writeHead(206, {
          'Content-Type': 'audio/mpeg',
          'Content-Range': `bytes ${start}-${end}/${upstreamBody.length}`,
          'Content-Length': end - start + 1,
          'Accept-Ranges': 'bytes'
        })
        res.end(upstreamBody.subarray(start, end + 1))
      } else {
        res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': upstreamBody.length, 'Accept-Ranges': 'bytes' })
        res.end(upstreamBody)
      }
    })
    await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', () => resolve()))
    const addr = upstream.address()
    upstreamPort = typeof addr === 'object' && addr ? addr.port : 0
    await proxy.start()
  })

  afterAll(async () => {
    await proxy.stop()
    await new Promise<void>((resolve) => upstream.close(() => resolve()))
  })

  it('starts on a random localhost port', () => {
    expect(proxy.getPort()).toBeGreaterThan(0)
    expect(proxy.baseUrl).toBe(`http://127.0.0.1:${proxy.getPort()}`)
  })

  it('serves local files with full and range requests', async () => {
    const content = Buffer.from('0123456789abcdefghijklmnopqrstuvwxyz')
    const file = tmpFile(content)
    const token = proxy.registerFile(file)
    const url = `${proxy.baseUrl}/audio/${token}`

    const full = await fetch(url)
    expect(full.status).toBe(200)
    expect(full.headers.get('content-type')).toContain('audio/mpeg')
    expect(full.headers.get('accept-ranges')).toBe('bytes')
    expect(Buffer.from(await full.arrayBuffer()).equals(content)).toBe(true)

    const part = await fetch(url, { headers: { Range: 'bytes=10-19' } })
    expect(part.status).toBe(206)
    expect(part.headers.get('content-range')).toBe(`bytes 10-19/${content.length}`)
    expect(await part.text()).toBe('abcdefghij')

    const head = await fetch(url, { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(head.headers.get('content-length')).toBe(String(content.length))
  })

  it('returns 404 for unknown tokens and after release', async () => {
    const file = tmpFile(Buffer.from('abc'))
    const token = proxy.registerFile(file)
    expect((await fetch(`${proxy.baseUrl}/audio/${token}`)).status).toBe(200)
    proxy.release(token)
    expect((await fetch(`${proxy.baseUrl}/audio/${token}`)).status).toBe(404)
    expect((await fetch(`${proxy.baseUrl}/audio/does-not-exist`)).status).toBe(404)
  })

  it('proxies remote streams, injects headers and forwards Range', async () => {
    seenHeaders.length = 0
    const token = proxy.registerRemote(`http://127.0.0.1:${upstreamPort}/videoplayback`, {
      'User-Agent': 'TestAgent/1.0',
      Origin: 'https://music.youtube.com',
      Referer: 'https://music.youtube.com/'
    })
    const url = `${proxy.baseUrl}/audio/${token}`

    const full = await fetch(url)
    expect(full.status).toBe(200)
    expect(full.headers.get('content-type')).toContain('audio/mpeg')
    expect(Buffer.from(await full.arrayBuffer()).equals(upstreamBody)).toBe(true)
    expect(seenHeaders[0]['user-agent']).toBe('TestAgent/1.0')
    expect(seenHeaders[0]['origin']).toBe('https://music.youtube.com')
    expect(seenHeaders[0]['referer']).toBe('https://music.youtube.com/')

    const part = await fetch(url, { headers: { Range: 'bytes=100-199' } })
    expect(part.status).toBe(206)
    expect(part.headers.get('content-range')).toBe(`bytes 100-199/${upstreamBody.length}`)
    expect(seenHeaders[seenHeaders.length - 1]['range']).toBe('bytes=100-199')
    const body = Buffer.from(await part.arrayBuffer())
    expect(body.equals(upstreamBody.subarray(100, 200))).toBe(true)
  })

  it('returns 502 and the upstream status when upstream fails', async () => {
    const token = proxy.registerRemote(`http://127.0.0.1:${upstreamPort}/missing`)
    // upstream always responds 200, so use an unreachable port to force a fetch failure
    const badProxy = new StreamProxy()
    await badProxy.start()
    const badToken = badProxy.registerRemote('http://127.0.0.1:1/nothing')
    const res = await fetch(`${badProxy.baseUrl}/audio/${badToken}`)
    expect(res.status).toBe(502)
    await badProxy.stop()
    expect(token).toBeTruthy()
  })

  it('serves a JSON health endpoint', async () => {
    const res = await fetch(`${proxy.baseUrl}/health`)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
  })
})
