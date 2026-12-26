import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { AddonClient, extractAddonTrackArray, matchTier } from '../../src/main/sources/addon/AddonClient'
import { AddonSource } from '../../src/main/sources/addon/AddonSource'
import { identifyAddonSource } from '../../src/main/sources/addon/SourceFormats'
import { streamResolvedUrl } from '../../src/main/sources/addon/AddonModels'

const FIXTURE_MP3 = path.resolve(__dirname, '../fixtures/audio/Tone One.mp3')

interface MockServer {
  port: number
  base: string
  requests: { method: string; url: string }[]
  close: () => Promise<void>
}

function startServer(handler: (req: http.IncomingMessage, res: http.ServerResponse, body?: string) => boolean): Promise<MockServer> {
  const requests: { method: string; url: string }[] = []
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let body = ''
      req.on('data', (chunk) => (body += chunk))
      req.on('end', () => {
        requests.push({ method: req.method ?? 'GET', url: req.url ?? '' })
        const handled = handler(req, res, body)
        if (!handled) {
          res.writeHead(404, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ error: 'not found' }))
        }
      })
    })
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      resolve({
        port,
        base: `http://127.0.0.1:${port}`,
        requests,
        close: () => new Promise<void>((r) => server.close(() => r()))
      })
    })
  })
}

function serveAudio(req: http.IncomingMessage, res: http.ServerResponse): void {
  const data = fs.readFileSync(FIXTURE_MP3)
  const range = req.headers.range
  if (range) {
    const m = /bytes=(\d+)-(\d*)/.exec(range)
    const start = Number(m?.[1] ?? 0)
    const end = m?.[2] ? Math.min(Number(m[2]), data.length - 1) : data.length - 1
    res.writeHead(206, {
      'Content-Type': 'audio/mpeg',
      'Content-Range': `bytes ${start}-${end}/${data.length}`,
      'Content-Length': end - start + 1,
      'Accept-Ranges': 'bytes'
    })
    res.end(data.subarray(start, end + 1))
  } else {
    res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': data.length, 'Accept-Ranges': 'bytes' })
    res.end(data)
  }
}

function json(res: http.ServerResponse, body: unknown, status: number = 200): void {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body))
}

describe('AddonClient against a local mock REST addon', () => {
  let srv: MockServer

  beforeAll(async () => {
    srv = await startServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (url.pathname === '/manifest.json') {
        json(res, {
          id: 'mock-addon',
          name: 'Mock Addon',
          version: '9.9.9',
          resources: ['search', 'stream'],
          settings: [
            { key: 'quality', default: 'FLAC', options: ['128', '320', 'FLAC', 'Hi-Res'] },
            { key: 'atmos', default: 'off', options: ['off', 'on'] }
          ],
          allowDownloads: true,
          lossless: true,
          hiRes: true
        })
        return true
      }
      if (url.pathname === '/search') {
        const q = url.searchParams.get('q') ?? ''
        json(res, {
          quality: url.searchParams.get('quality'),
          atmos: url.searchParams.get('atmos'),
          tracks: [
            { id: `search-${q}`, title: 'Blinding Lights', artist: 'The Weeknd', album: 'After Hours', duration: 200, audioQuality: 'FLAC', art: 'x' }
          ]
        })
        return true
      }
      if (url.pathname.startsWith('/stream/')) {
        const id = url.pathname.slice('/stream/'.length)
        if (id === 'id-fallback') {
          res.writeHead(404, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ error: 'use query form' }))
          return true
        }
        json(res, { url: `http://127.0.0.1:${srv.port}/audio/stream.mp3`, format: 'flac', quality: '24-bit/96kHz' })
        return true
      }
      if (url.pathname === '/stream' && url.searchParams.get('id')) {
        json(res, { url: `http://127.0.0.1:${srv.port}/audio/stream.mp3`, format: 'flac', quality: '24-bit/96kHz' })
        return true
      }
      if (url.pathname === '/audio/stream.mp3') {
        serveAudio(req, res)
        return true
      }
      return false
    })
  })

  afterAll(async () => {
    await srv.close()
  })

  it('identifies a REST addon from its URL', async () => {
    const id = await identifyAddonSource(srv.base)
    expect(id.manifest.name).toBe('Mock Addon')
    expect(id.manifest.protocol).toBe('REST')
    expect(id.baseUrl).toBe(srv.base)
  })

  it('fetches the manifest, searches with tier settings and resolves a stream', async () => {
    const client = new AddonClient(srv.base)
    const manifest = await client.manifest()
    expect(manifest.name).toBe('Mock Addon')
    expect(manifest.protocol).toBe('REST')
    // manifest is cached
    const before = srv.requests.filter((r) => r.url.startsWith('/manifest.json')).length
    await client.manifest()
    const after = srv.requests.filter((r) => r.url.startsWith('/manifest.json')).length
    expect(after).toBe(before)

    const tracks = await client.search('Blinding Lights The Weeknd', 'lossless', true)
    expect(tracks.length).toBe(1)
    expect(tracks[0].title).toBe('Blinding Lights')
    expect(tracks[0].artist).toBe('The Weeknd')
    const searchReq = srv.requests.filter((r) => r.url.startsWith('/search')).pop()
    expect(searchReq?.url).toContain('q=Blinding+Lights+The+Weeknd')
    expect(searchReq?.url).toContain('quality=Hi-Res')
    expect(searchReq?.url).toContain('atmos=on')

    const stream = await client.stream('abc', 'lossless', false)
    expect(streamResolvedUrl(stream)).toBe(`http://127.0.0.1:${srv.port}/audio/stream.mp3`)
    expect(stream.format).toBe('flac')
  })

  it('falls back to /stream?id= when /stream/<id> returns 404', async () => {
    const client = new AddonClient(srv.base)
    const stream = await client.stream('id-fallback', 'lossless', false)
    expect(streamResolvedUrl(stream)).toBe(`http://127.0.0.1:${srv.port}/audio/stream.mp3`)
    expect(srv.requests.some((r) => r.url.startsWith('/stream?') && r.url.includes('id=id-fallback'))).toBe(true)
  })

  it('AddonSource searches, matches and streams with inferred lossless format', async () => {
    const source = new AddonSource({ id: 'mock', label: 'Mock Addon', baseUrl: srv.base })
    const health = await source.health()
    expect(health.ok).toBe(true)
    const candidates = await source.search('Blinding Lights', 10, { kind: 'lossless', wantsDolbyAtmos: false })
    expect(candidates.length).toBe(1)
    expect(candidates[0].isLossless).toBe(true)
    const stream = await source.stream(candidates[0].trackId, { kind: 'lossless', wantsDolbyAtmos: false })
    expect(stream).not.toBeNull()
    expect(stream?.format.isLossless).toBe(true)
    expect(stream?.format.sampleRateHz).toBe(96000)
    expect(stream?.format.bitDepth).toBe(24)
    expect(stream?.url).toContain('/audio/stream.mp3')
    expect(stream?.belowRequest).toBe(false)
  })

  it('extractAddonTrackArray still parses the search envelope', () => {
    const parsed = extractAddonTrackArray(JSON.stringify({ tracks: [{ id: 'x', title: 'y', artist: 'z' }] }))
    expect(parsed[0].id).toBe('x')
  })
})

describe('OpenSubsonic and Jellyfin server detection', () => {
  it('identifies an OpenSubsonic server and uses search3/stream endpoints', async () => {
    let searchUrl = ''
    const srv = await startServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (url.pathname === '/rest/ping.view') {
        json(res, { 'subsonic-response': { status: 'ok', version: '1.16.1', type: 'navidrome', serverVersion: '0.53.0' } })
        return true
      }
      if (url.pathname === '/rest/search3.view') {
        searchUrl = req.url ?? ''
        json(res, { 'subsonic-response': { status: 'ok', searchResult3: { song: [{ id: 'song-1', title: 'Blinding Lights', artist: 'The Weeknd', duration: 200, album: 'After Hours' }] } } })
        return true
      }
      if (url.pathname === '/rest/stream.view') {
        serveAudio(req, res)
        return true
      }
      return false
    })
    try {
      const id = await identifyAddonSource(`${srv.base}/rest`)
      expect(id.manifest.protocol).toBe('OPENSUBSONIC')
      expect(id.manifest.name).toBe('navidrome')
      const source = new AddonSource({ id: 'sub', label: 'My Navidrome', baseUrl: srv.base })
      const candidates = await source.search('Blinding Lights', 5, { kind: 'lossless', wantsDolbyAtmos: false })
      expect(candidates[0].title).toBe('Blinding Lights')
      expect(searchUrl).toContain('query=Blinding+Lights')
      expect(searchUrl).toContain('songCount=20')
      const stream = await source.stream('song-1', { kind: 'lossless', wantsDolbyAtmos: false })
      expect(stream?.url).toContain('/rest/stream.view')
      expect(stream?.url).toContain('id=song-1')
      expect(stream?.url).toContain('format=raw')
    } finally {
      await srv.close()
    }
  })

  it('identifies a Jellyfin server and searches /Items', async () => {
    let streamUrl = ''
    const srv = await startServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (url.pathname === '/System/Info/Public') {
        json(res, { ServerName: 'MyJellyfin', Id: 'jf-id-1', Version: '10.9.6' })
        return true
      }
      if (url.pathname === '/Items') {
        json(res, { Items: [{ Id: 'jf-track-1', Name: 'Blinding Lights', Artists: ['The Weeknd'], RunTimeTicks: 2000000000, Album: 'After Hours' }] })
        return true
      }
      if (url.pathname.startsWith('/Audio/')) {
        streamUrl = req.url ?? ''
        serveAudio(req, res)
        return true
      }
      return false
    })
    try {
      const id = await identifyAddonSource(srv.base)
      expect(id.manifest.protocol).toBe('JELLYFIN')
      expect(id.manifest.name).toBe('MyJellyfin')
      const source = new AddonSource({ id: 'jf', label: 'My Jellyfin', baseUrl: srv.base })
      const candidates = await source.search('Blinding Lights', 5, { kind: 'lossless', wantsDolbyAtmos: false })
      expect(candidates[0].title).toBe('Blinding Lights')
      expect(candidates[0].artist).toBe('The Weeknd')
      const stream = await source.stream('jf-track-1', { kind: 'lossless', wantsDolbyAtmos: false })
      expect(stream?.url).toContain('/Audio/jf-track-1/stream')
      expect(stream?.url).toContain('static=true')
      // The URL is streamed directly by Jellyfin; fetching it with a Range must return audio
      const probe = await fetch(stream!.url, { headers: { Range: 'bytes=0-63' } })
      expect(probe.status).toBe(206)
      expect((await probe.arrayBuffer()).byteLength).toBe(64)
      expect(streamUrl).toContain('/Audio/jf-track-1/stream')
    } finally {
      await srv.close()
    }
  })
})

describe('matchTier sanity', () => {
  it('matches the Android tier mapping', () => {
    expect(matchTier('lossless', ['FLAC', 'Hi-Res'])).toBe('Hi-Res')
    expect(matchTier('high', ['128', '320'])).toBe('320')
    expect(matchTier('low', ['64', '128'])).toBe('128')
  })
})
