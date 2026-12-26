import { describe, expect, it } from 'vitest'
import { parseYouTubeInput } from '../../src/main/imports/YouTubeImporter'
import {
  extractAccessTokenRegex,
  extractNextDataJson,
  extractSessionToken,
  isSpotifyInput,
  parseSpotifyNextData,
  parseSpotifyRow,
  parseSpotifyTarget,
  PLAYLIST_QUERY_HASH,
  SPOTIFY_USER_AGENT
} from '../../src/main/imports/SpotifyScraper'

describe('parseYouTubeInput', () => {
  it('parses playlist links', () => {
    expect(parseYouTubeInput('https://www.youtube.com/playlist?list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI')).toEqual({
      kind: 'playlist',
      id: 'PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI',
      url: 'https://www.youtube.com/playlist?list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI'
    })
    expect(parseYouTubeInput('https://music.youtube.com/playlist?list=OLAK5uy_kABCDEFGHIJ')).toMatchObject({ kind: 'playlist', id: 'OLAK5uy_kABCDEFGHIJ' })
    expect(parseYouTubeInput('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1234567890123456')).toMatchObject({ kind: 'playlist', id: 'PL1234567890123456' })
    expect(parseYouTubeInput('PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI')).toMatchObject({ kind: 'playlist', id: 'PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI' })
    expect(parseYouTubeInput('VLPLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI')).toMatchObject({ kind: 'playlist', id: 'PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI' })
  })
  it('parses video links', () => {
    expect(parseYouTubeInput('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toMatchObject({ kind: 'video', id: 'dQw4w9WgXcQ' })
    expect(parseYouTubeInput('https://music.youtube.com/watch?v=dQw4w9WgXcQ&feature=share')).toMatchObject({ kind: 'video', id: 'dQw4w9WgXcQ' })
    expect(parseYouTubeInput('https://youtu.be/dQw4w9WgXcQ?si=abc')).toMatchObject({ kind: 'video', id: 'dQw4w9WgXcQ' })
    expect(parseYouTubeInput('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toMatchObject({ kind: 'video', id: 'dQw4w9WgXcQ' })
    expect(parseYouTubeInput('dQw4w9WgXcQ')).toMatchObject({ kind: 'video', id: 'dQw4w9WgXcQ' })
    expect(parseYouTubeInput('music.youtube.com/watch?v=dQw4w9WgXcQ')).toMatchObject({ kind: 'video', id: 'dQw4w9WgXcQ' })
  })
  it('rejects non-YouTube and empty input', () => {
    expect(parseYouTubeInput('')).toBeNull()
    expect(parseYouTubeInput('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M')).toBeNull()
    expect(parseYouTubeInput('hello world')).toBeNull()
    expect(parseYouTubeInput('https://example.com/watch?v=dQw4w9WgXcQ')).toBeNull()
    expect(parseYouTubeInput('short')).toBeNull()
  })
})

describe('parseSpotifyTarget', () => {
  it('parses Spotify URIs', () => {
    expect(parseSpotifyTarget('spotify:playlist:37i9dQZF1DXcBWIGoYBM5M')).toEqual({ type: 'playlist', id: '37i9dQZF1DXcBWIGoYBM5M', canonicalUrl: 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M' })
    expect(parseSpotifyTarget('spotify:track:4cOdK2wGLETKBW3PvgPWqT')).toMatchObject({ type: 'track', id: '4cOdK2wGLETKBW3PvgPWqT' })
  })
  it('parses Spotify URLs with intl / embed prefixes', () => {
    expect(parseSpotifyTarget('https://open.spotify.com/album/6JWc4iAiJ9FjyK0B59ABb4')).toMatchObject({ type: 'album', id: '6JWc4iAiJ9FjyK0B59ABb4' })
    expect(parseSpotifyTarget('https://open.spotify.com/intl-de/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc')).toMatchObject({ type: 'playlist', id: '37i9dQZF1DXcBWIGoYBM5M' })
    expect(parseSpotifyTarget('open.spotify.com/embed/track/4cOdK2wGLETKBW3PvgPWqT')).toMatchObject({ type: 'track', id: '4cOdK2wGLETKBW3PvgPWqT' })
  })
  it('rejects invalid inputs', () => {
    expect(parseSpotifyTarget('')).toBeNull()
    expect(parseSpotifyTarget('https://open.spotify.com/artist/0TnOYISbd1XYRBk9myaseg')).toBeNull()
    expect(parseSpotifyTarget('https://example.com/playlist/37i9dQZF1DXcBWIGoYBM5M')).toBeNull()
    expect(parseSpotifyTarget('spotify:playlist:short')).toBeNull()
  })
  it('isSpotifyInput detects Spotify-looking strings', () => {
    expect(isSpotifyInput('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M')).toBe(true)
    expect(isSpotifyInput('spotify:album:6JWc4iAiJ9FjyK0B59ABb4')).toBe(true)
    expect(isSpotifyInput('https://spotify.link/abc')).toBe(true)
    expect(isSpotifyInput('37i9dQZF1DXcBWIGoYBM5M')).toBe(true)
    expect(isSpotifyInput('https://youtube.com/playlist?list=PL123')).toBe(false)
  })
})

describe('Spotify embed parsing', () => {
  const html = '<html><head><script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"state":{"data":{"entity":{"uri":"spotify:playlist:37i9dQZF1DXcBWIGoYBM5M","name":"My Spotify Playlist","trackList":[{"track":{"uri":"spotify:track:4cOdK2wGLETKBW3PvgPWqT","name":"Blinding Lights","artists":[{"name":"The Weeknd"}],"duration_ms":200040,"albumOfTrack":{"name":"After Hours"}}}]}}}}}}</script></head></html>'

  it('extracts __NEXT_DATA__ JSON', () => {
    const json = extractNextDataJson(html)
    expect(json?.props?.pageProps?.state?.data?.entity?.name).toBe('My Spotify Playlist')
    expect(extractNextDataJson('<html>no next data</html>')).toBeNull()
    expect(extractNextDataJson('<script id="__NEXT_DATA__">[]</script>')).toBeNull()
  })

  it('parses a playlist entity from __NEXT_DATA__', () => {
    const target = parseSpotifyTarget('spotify:playlist:37i9dQZF1DXcBWIGoYBM5M')!
    const parsed = parseSpotifyNextData(target, extractNextDataJson(html)!)
    expect(parsed.title).toBe('My Spotify Playlist')
    expect(parsed.tracks.length).toBe(1)
    expect(parsed.tracks[0]).toMatchObject({ title: 'Blinding Lights', artist: 'The Weeknd', album: 'After Hours', durationSec: 200 })
    expect(parsed.tracks[0].unavailable).toBe(false)
  })

  it('parses a track entity with a null artist fallback', () => {
    const trackTarget = parseSpotifyTarget('spotify:track:4cOdK2wGLETKBW3PvgPWqT')!
    const root = {
      props: {
        pageProps: {
          state: {
            data: {
              entity: {
                uri: 'spotify:track:4cOdK2wGLETKBW3PvgPWqT',
                name: 'Blinding Lights',
                subtitle: 'The Weeknd',
                duration_ms: 200040
              }
            }
          }
        }
      }
    }
    const parsed = parseSpotifyNextData(trackTarget, root)
    expect(parsed.title).toBe('Blinding Lights')
    expect(parsed.tracks.length).toBe(1)
    expect(parsed.tracks[0].artist).toBe('The Weeknd')
    expect(parsed.tracks[0].durationSec).toBe(200)
  })

  it('parseSpotifyRow handles objects, arrays, explicit flags and unavailable entries', () => {
    const row = parseSpotifyRow(
      {
        uri: 'spotify:track:4cOdK2wGLETKBW3PvgPWqT',
        __typename: 'Track',
        name: 'Song',
        artists: { items: [{ profile: { name: 'Artist A' } }, { name: 'Artist B' }] },
        trackDuration: { totalMilliseconds: 185000 },
        contentRating: { label: 'EXPLICIT' },
        albumOfTrack: { name: 'Album', coverArt: { sources: [{ url: 'https://img/cover.jpg' }] } }
      },
      0
    )
    expect(row).toMatchObject({ title: 'Song', artist: 'Artist A', allArtists: 'Artist A, Artist B', album: 'Album', durationSec: 185, isExplicit: true, coverArtUrl: 'https://img/cover.jpg', unavailable: false })
    const bad = parseSpotifyRow({ __typename: 'Episodes', uri: 'spotify:episode:1', name: 'Episode' }, 0)
    expect(bad.unavailable).toBe(true)
    expect(parseSpotifyRow(null, 0).unavailable).toBe(true)
  })

  it('extracts session / access tokens from next data or html', () => {
    expect(extractAccessTokenRegex('..."accessToken":"abc123"...')).toBe('abc123')
    expect(extractSessionToken({ props: { pageProps: { state: { settings: { session: { accessToken: 'tok' } } } } } }, '')).toBe('tok')
    expect(extractSessionToken(null, '"accessToken":"fromHtml"')).toBe('fromHtml')
    expect(extractSessionToken(null, 'nothing')).toBeNull()
  })

  it('keeps the Android constants', () => {
    expect(PLAYLIST_QUERY_HASH).toBe('91d4c2bc3e0cd1bc672281c4f1f59f43ff55ba726ca04a45810d99bd091f3f0e')
    expect(SPOTIFY_USER_AGENT).toContain('Mozilla/5.0')
  })
})
