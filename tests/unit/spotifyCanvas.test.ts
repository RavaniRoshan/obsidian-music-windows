import { beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('electron', () => ({
  BrowserWindow: class {},
  ipcMain: { on: vi.fn() },
  session: {
    fromPartition: () => ({
      cookies: { get: async () => [], set: async () => undefined },
      setUserAgent: () => undefined,
      clearStorageData: async () => undefined
    })
  },
  app: { getPath: () => os.tmpdir(), isPackaged: false }
}))

import {
  CANVAS_CACHE_URL,
  CANVAS_URL_REGEX,
  KNOWN_CANVAS_HASH,
  PATHFINDER_SEARCH_HASH,
  buildPathfinderSearchUrl,
  buildSearchTracksVariables,
  encodeCanvasRequest,
  extractCanvasUrlFromBytes,
  extractSetCookieValue,
  getCanvasUrl,
  getSpotifyStatus,
  initSpotifyCanvasService,
  isCanvasMatch,
  normalizeCanvasText,
  parseAppServerConfigClientVersion,
  parseCanvasPathfinderResponse,
  parseRestSearchResponse,
  parseSearchTracksResponse,
  parseSpotifyTokenPayload,
  parseWebPlayerScriptUrls,
  resetSpotifyCanvasForTests,
  selectCanvasHashFromScripts
} from '../../src/main/spotify/SpotifyCanvasService'
import { SettingsStore } from '../../src/main/settings/SettingsStore'

describe('Spotify token payload parsing (port of SpotifyToken.TokenBridge)', () => {
  const now = 1_700_000_000_000
  it('parses a signed-in token payload', () => {
    const parsed = parseSpotifyTokenPayload(
      JSON.stringify({ accessToken: 'BQ-token', isAnonymous: false, accessTokenExpirationTimestampMs: now + 3600_000, clientId: 'client-1' }),
      now
    )
    expect(parsed).toEqual({ accessToken: 'BQ-token', isAnonymous: false, expiresAtMs: now + 3600_000, clientId: 'client-1' })
  })
  it('flags anonymous tokens and falls back to a default lifetime when expiry is in the past', () => {
    const anon = parseSpotifyTokenPayload(JSON.stringify({ accessToken: 'x', isAnonymous: true, accessTokenExpirationTimestampMs: now + 1000 }), now)
    expect(anon?.isAnonymous).toBe(true)
    const expired = parseSpotifyTokenPayload(JSON.stringify({ accessToken: 'y', isAnonymous: false, accessTokenExpirationTimestampMs: now - 1000 }), now)
    expect(expired?.expiresAtMs).toBe(now + 3_600_000)
    expect(expired?.clientId).toBeNull()
  })
  it('rejects empty or invalid payloads', () => {
    expect(parseSpotifyTokenPayload(null)).toBeNull()
    expect(parseSpotifyTokenPayload('')).toBeNull()
    expect(parseSpotifyTokenPayload('{"isAnonymous":false}')).toBeNull()
    expect(parseSpotifyTokenPayload('not json')).toBeNull()
    expect(parseSpotifyTokenPayload(JSON.stringify({ accessToken: '   ' }))).toBeNull()
  })
})

describe('Canvas track matching', () => {
  it('normalizes text like the Android normalize()', () => {
    expect(normalizeCanvasText('Blinding Lights')).toBe('blindinglights')
    expect(normalizeCanvasText('The Weeknd')).toBe('theweeknd')
    expect(normalizeCanvasText('Arijit Singh')).toBe('arijitsingh')
  })
  it('matches when title and artist overlap', () => {
    expect(isCanvasMatch('Blinding Lights', ['The Weeknd'], 'Blinding Lights', 'The Weeknd')).toBe(true)
    expect(isCanvasMatch('Blinding Lights (Remix)', ['The Weeknd'], 'Blinding Lights', 'The Weeknd')).toBe(true)
    expect(isCanvasMatch('Blinding Lights', ['The Weeknd', 'Guest'], 'Blinding Lights', 'The Weeknd')).toBe(true)
  })
  it('rejects a different title or artist', () => {
    expect(isCanvasMatch('Save Your Tears', ['The Weeknd'], 'Blinding Lights', 'The Weeknd')).toBe(false)
    expect(isCanvasMatch('Blinding Lights', ['Someone Else'], 'Blinding Lights', 'The Weeknd')).toBe(false)
  })
  it('skips the artist filter when no target artist is known', () => {
    expect(isCanvasMatch('Song', ['X'], 'Song', '')).toBe(true)
    expect(isCanvasMatch('Song', [], 'Song', '')).toBe(true)
  })
})

describe('Pathfinder search', () => {
  it('builds the Android searchTracks variables and URL', () => {
    const variables = JSON.parse(buildSearchTracksVariables('Blinding Lights', 'The Weeknd', 'After Hours')) as Record<string, unknown>
    expect(variables).toEqual({
      searchTerm: 'Blinding Lights The Weeknd After Hours',
      offset: 0,
      limit: 10,
      numberOfTopResults: 5,
      includeAudiobooks: false,
      includePreReleases: false
    })
    const url = buildPathfinderSearchUrl('Blinding Lights', 'The Weeknd', null)
    expect(url.startsWith('https://api-partner.spotify.com/pathfinder/v1/query?operationName=searchTracks&')).toBe(true)
    expect(decodeURIComponent(url)).toContain(`"sha256Hash":"${PATHFINDER_SEARCH_HASH}"`)
    expect(url).toContain(encodeURIComponent('Blinding Lights The Weeknd'))
  })

  it('parses the pathfinder searchTracks response and matches the query', () => {
    const body = JSON.stringify({
      data: {
        searchV2: {
          tracksV2: {
            items: [
              { item: { data: { uri: 'spotify:track:0000000000000000000001', name: 'Blinding Lights', artists: { items: [{ profile: { name: 'The Weeknd' } }] } } } }
            ]
          }
        }
      }
    })
    expect(parseSearchTracksResponse(body, 'Blinding Lights', 'The Weeknd')).toBe('spotify:track:0000000000000000000001')
    expect(parseSearchTracksResponse(body, 'Other Song', 'Other Artist')).toBeNull()
    expect(parseSearchTracksResponse('not json', 'x', 'y')).toBeNull()
  })

  it('parses the REST search fallback', () => {
    const body = JSON.stringify({ tracks: { items: [{ uri: 'spotify:track:0000000000000000000002', name: 'Blinding Lights', artists: [{ name: 'The Weeknd' }] }] } })
    expect(parseRestSearchResponse(body, 'Blinding Lights', 'The Weeknd')).toBe('spotify:track:0000000000000000000002')
    expect(parseRestSearchResponse(body, 'Nope', 'The Weeknd')).toBeNull()
    expect(parseRestSearchResponse('{}', 'a', 'b')).toBeNull()
  })
})

describe('Canvas lookup helpers', () => {
  it('parses a pathfinder canvas response', () => {
    const body = JSON.stringify({ data: { trackUnion: { canvas: { url: 'https://canvaz.scdn.co/upload/abc.cnvs.mp4' } } } })
    expect(parseCanvasPathfinderResponse(body)).toBe('https://canvaz.scdn.co/upload/abc.cnvs.mp4')
    expect(parseCanvasPathfinderResponse(JSON.stringify({ data: { trackUnion: { canvas: { url: 'http://insecure/x.mp4' } } } }))).toBeNull()
    expect(parseCanvasPathfinderResponse(JSON.stringify({ data: { trackUnion: { canvas: { url: 'https://x.com/not-a-video.jpg' } } } }))).toBeNull()
    expect(parseCanvasPathfinderResponse('nope')).toBeNull()
    expect(parseCanvasPathfinderResponse(JSON.stringify({ data: {} }))).toBeNull()
  })

  it('finds the live canvas hash inside web player scripts', () => {
    const scripts = [
      'var a=["other","query","aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"];',
      'var b=["canvas","query","575138ab27cd5c1b3e54da54d0a7cc8d85485402de26340c2145f0f6bb5e7a9f"];'
    ]
    expect(selectCanvasHashFromScripts(scripts)).toBe(KNOWN_CANVAS_HASH)
    expect(selectCanvasHashFromScripts(['nothing here'])).toBeNull()
    expect(selectCanvasHashFromScripts([])).toBeNull()
  })

  it('discovers web player script URLs from the Spotify home HTML', () => {
    const html = '<script src="https://open.spotifycdn.com/cdn/build/web-player/web-player.abc123.js"></script><script src="https://open.spotifycdn.com/cdn/build/web-player/vendor.xyz.js"></script><script src="https://open.spotifycdn.com/cdn/build/web-player/web-player.abc123.js"></script>'
    expect(parseWebPlayerScriptUrls(html)).toEqual([
      'https://open.spotifycdn.com/cdn/build/web-player/web-player.abc123.js',
      'https://open.spotifycdn.com/cdn/build/web-player/vendor.xyz.js'
    ])
    expect(parseWebPlayerScriptUrls('<html></html>')).toEqual([])
  })

  it('decodes appServerConfig for the client version', () => {
    const config = Buffer.from(JSON.stringify({ clientVersion: '1.2.3.4', other: true }), 'utf8').toString('base64')
    const html = `<script id="appServerConfig" type="text/plain">${config}</script>`
    expect(parseAppServerConfigClientVersion(html)).toBe('1.2.3.4')
    expect(parseAppServerConfigClientVersion('<html></html>')).toBeNull()
    expect(parseAppServerConfigClientVersion('<script id="appServerConfig" type="text/plain">not-base64!!</script>')).toBeNull()
  })

  it('extracts a cookie value from Set-Cookie headers', () => {
    expect(extractSetCookieValue(['sp_t=abc123; Path=/; Secure', 'sp_dc=zzz; Path=/'], 'sp_t')).toBe('abc123')
    expect(extractSetCookieValue(['x=1'], 'sp_t')).toBeNull()
    expect(extractSetCookieValue([], 'sp_t')).toBeNull()
  })

  it('encodes the canvaz-cache protobuf request', () => {
    const uri = 'spotify:track:-4cOdK2wGLETKBW3PvgPWqT'
    const bytes = encodeCanvasRequest(uri)
    // outer: 0x0a <trackLen>; inner: 0x0a <uriLen> <uri>
    expect(bytes[0]).toBe(0x0a)
    const innerLen = bytes.length - 2
    expect(bytes[1]).toBe(innerLen)
    expect(bytes[2]).toBe(0x0a)
    expect(bytes[3]).toBe(Buffer.byteLength(uri, 'utf8'))
    expect(bytes.subarray(4).toString('utf8')).toBe(uri)
  })

  it('extracts a .cnvs.mp4 URL from binary protobuf bytes', () => {
    const url = 'https://canvaz.scdn.co/upload/artist/abc.cnvs.mp4'
    const buf = Buffer.concat([Buffer.from([0x08, 0x01]), Buffer.from(`{"url":"${url}"}`, 'latin1'), Buffer.from([0x00, 0x02])])
    expect(extractCanvasUrlFromBytes(buf)).toBe(url)
    expect(extractCanvasUrlFromBytes(Buffer.from('no url here'))).toBeNull()
    expect(CANVAS_URL_REGEX.test(url)).toBe(true)
    expect(CANVAS_CACHE_URL).toContain('spclient.wg.spotify.com')
  })
})

describe('Spotify Canvas service guards', () => {
  let store: SettingsStore
  beforeEach(() => {
    resetSpotifyCanvasForTests()
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-canvas-settings-'))
    store = new SettingsStore(dir)
    initSpotifyCanvasService(store)
  })

  it('reports connected only when an sp_dc token is saved', () => {
    expect(getSpotifyStatus()).toEqual({ connected: false, canvasEnabled: false })
    store.set('spotify_spdc_token', 'some-sp-dc')
    expect(getSpotifyStatus()).toEqual({ connected: true, canvasEnabled: false })
    store.set('show_canvas', true)
    expect(getSpotifyStatus()).toEqual({ connected: true, canvasEnabled: true })
  })

  it('returns no canvas when show_canvas is off or no account is connected', async () => {
    expect(await getCanvasUrl({ title: 'Blinding Lights', artist: 'The Weeknd' })).toEqual({ url: null })
    store.set('spotify_spdc_token', 'some-sp-dc')
    expect(await getCanvasUrl({ title: 'Blinding Lights', artist: 'The Weeknd' })).toEqual({ url: null })
  })
})
