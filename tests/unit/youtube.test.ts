import { describe, expect, it } from 'vitest'
import {
  inferItemType,
  normalizeHomeSections,
  normalizeItem,
  pickThumbnail,
  pickTopResult,
  parseViewCount,
  type YTItemLike
} from '../../src/main/sources/youtube/YouTubeMusicClient'
import {
  buildYtDlpArgs,
  isStreamUrlStale,
  parseYtDlpInfo,
  parseYtDlpStderr,
  pickBestAudioFormat,
  type YTAudioFormatLike
} from '../../src/main/sources/youtube/YouTubeStreamResolver'
import type { Track } from '../../src/shared/types'

const responsiveSong: YTItemLike = {
  id: 'JCf7lKL1UQ4',
  item_type: 'song',
  title: 'Big Dawgs',
  artists: [{ name: 'Hanumankind' }, { name: 'Kalmi' }],
  album: { name: 'Big Dawgs' },
  duration: { seconds: 191, text: '3:11' },
  views: '333M views',
  thumbnails: [
    { url: 'https://yt3.googleusercontent.com/small', width: 60, height: 60 },
    { url: 'https://yt3.googleusercontent.com/large', width: 544, height: 544 }
  ]
}

const twoRowAlbum: YTItemLike = {
  id: 'MPREb_H5uHOLVRnYc',
  item_type: 'album',
  title: 'Big Dawgs',
  author: { name: 'Hanumankind' },
  year: '2024',
  thumbnail: [
    { url: 'https://yt3.googleusercontent.com/album-small', width: 60, height: 60 },
    { url: 'https://yt3.googleusercontent.com/album-large', width: 544, height: 544 }
  ]
}

describe('YouTubeMusicClient normalization', () => {
  it('normalizes a responsive song item', () => {
    expect(normalizeItem(responsiveSong)).toEqual({
      videoId: 'JCf7lKL1UQ4',
      title: 'Big Dawgs',
      artist: 'Hanumankind, Kalmi',
      album: 'Big Dawgs',
      durationSec: 191,
      thumbnailUrl: 'https://yt3.googleusercontent.com/large',
      type: 'song',
      views: 333_000_000
    })
  })

  it('normalizes a two-row album item', () => {
    const track = normalizeItem(twoRowAlbum)
    expect(track?.videoId).toBe('MPREb_H5uHOLVRnYc')
    expect(track?.type).toBe('album')
    expect(track?.artist).toBe('Hanumankind')
    expect(track?.thumbnailUrl).toBe('https://yt3.googleusercontent.com/album-large')
  })

  it('uses the name field for artists (YouTube omits title on artist rows)', () => {
    const artist = normalizeItem({ id: 'UCVNrGn22OvcY7BQBsN6RvWg', item_type: 'artist', name: 'Hanumankind', thumbnails: [{ url: 'https://yt3.googleusercontent.com/a', width: 300 }] })
    expect(artist?.title).toBe('Hanumankind')
    expect(artist?.type).toBe('artist')
  })

  it('infers types from browse ids when item_type is missing', () => {
    expect(inferItemType('MPREb_123')).toBe('album')
    expect(inferItemType('OLAK5uy_abc')).toBe('album')
    expect(inferItemType('UCVNrGn22Ovc')).toBe('artist')
    expect(inferItemType('VLPLabc')).toBe('playlist')
    expect(inferItemType('PLabc')).toBe('playlist')
    expect(inferItemType('dQw4w9WgXcQ')).toBe('song')
    expect(inferItemType('x', 'library_artist')).toBe('artist')
    expect(inferItemType('x', 'podcast_show')).toBe('podcast_show')
  })

  it('returns null for items without id or title', () => {
    expect(normalizeItem({ id: '', title: 'X' })).toBeNull()
    expect(normalizeItem({ id: 'abc' })).toBeNull()
    expect(normalizeItem(null)).toBeNull()
  })

  it('falls back to parsing the subtitle for the artist', () => {
    const t = normalizeItem({ id: 'abc', item_type: 'video', title: 'Video title', subtitle: { toString: () => 'Video • 45M views • Ed Sheeran' } })
    expect(t?.artist).toBe('Ed Sheeran')
  })

  it('pickThumbnail chooses the largest width', () => {
    expect(pickThumbnail([{ url: 'a', width: 60 }, { url: 'b', width: 544 }, { url: 'c', width: 120 }])).toBe('b')
    expect(pickThumbnail([])).toBeNull()
    expect(pickThumbnail(null)).toBeNull()
  })

  it('parseViewCount parses K/M/B suffixes', () => {
    expect(parseViewCount('333M views')).toBe(333_000_000)
    expect(parseViewCount('6.7K views')).toBe(6700)
    expect(parseViewCount('1.2B views')).toBe(1_200_000_000)
    expect(parseViewCount('850 views')).toBe(850)
    expect(parseViewCount('')).toBeNull()
  })

  it('pickTopResult prefers an exact title match, then artist match', () => {
    const make = (title: string, artist: string, views?: number): Track => ({ videoId: title + artist, title, artist, views })
    const songs = [make('Big Dawg', 'Other', 10), make('Big Dawgs', 'Hanumankind', 5), make('Holiday', 'Hanumankind', 1_000_000)]
    expect(pickTopResult('Hanumankind Big Dawgs', songs)?.title).toBe('Big Dawgs')
    expect(pickTopResult('Hanumankind', songs)?.title).toBe('Holiday')
    expect(pickTopResult('', [])).toBeNull()
  })

  it('normalizeHomeSections keeps only carousels with tracks and dedupes ids', () => {
    const sections = normalizeHomeSections([
      {
        type: 'MusicCarouselShelf',
        header: { title: { toString: () => 'Cosy season' } },
        contents: [responsiveSong]
      },
      { type: 'MusicTasteBuilderShelf' },
      { type: 'MusicCarouselShelf', header: { title: { toString: () => 'Empty shelf' } }, contents: [] },
      {
        type: 'MusicCarouselShelf',
        header: { title: { toString: () => 'Cosy season' } },
        contents: [twoRowAlbum]
      }
    ])
    expect(sections.map((s) => s.title)).toEqual(['Cosy season', 'Cosy season'])
    expect(sections[0].id).toBe('cosy-season')
    expect(sections[1].id).toBe('cosy-season-3')
  })
})

describe('YouTubeStreamResolver helpers', () => {
  const formats: YTAudioFormatLike[] = [
    { itag: 137, mime_type: 'video/mp4', bitrate: 4000000, has_audio: false, has_video: true, url: 'https://x/video' },
    { itag: 140, mime_type: 'audio/mp4; codecs="mp4a.40.2"', bitrate: 131046, has_audio: true, has_video: false, url: 'https://x/aac' },
    { itag: 251, mime_type: 'audio/webm; codecs="opus"', bitrate: 146263, has_audio: true, has_video: false, url: 'https://x/opus' },
    { itag: 249, mime_type: 'audio/webm; codecs="opus"', bitrate: 59124, has_audio: true, has_video: false, signature_cipher: 's=abc' },
    { itag: 139, mime_type: 'audio/mp4', bitrate: 50661, has_audio: true, has_video: false } // no URL/cipher → unusable
  ]

  it('picks the highest bitrate usable audio-only format', () => {
    const best = pickBestAudioFormat(formats)
    expect(best?.itag).toBe(251)
  })

  it('ignores video formats and audio formats without url/cipher', () => {
    const onlyUnusable = formats.filter((f) => f.itag === 139 || f.itag === 137)
    expect(pickBestAudioFormat(onlyUnusable)).toBeNull()
  })

  it('prefers Opus on equal bitrate', () => {
    const tie: YTAudioFormatLike[] = [
      { itag: 140, mime_type: 'audio/mp4', bitrate: 128000, has_audio: true, url: 'u1' },
      { itag: 251, mime_type: 'audio/webm; codecs="opus"', bitrate: 128000, has_audio: true, url: 'u2' }
    ]
    expect(pickBestAudioFormat(tie)?.itag).toBe(251)
  })

  it('detects stale stream URLs from the expire parameter', () => {
    const now = 1_800_000_000_000
    const fresh = 'https://rr1---sn.googlevideo.com/videoplayback?expire=' + (Math.floor(now / 1000) + 3600)
    const stale = 'https://rr1---sn.googlevideo.com/videoplayback?expire=' + (Math.floor(now / 1000) + 30)
    expect(isStreamUrlStale(fresh, now)).toBe(false)
    expect(isStreamUrlStale(stale, now)).toBe(true)
    expect(isStreamUrlStale('https://example.com/audio', now)).toBe(false)
    expect(isStreamUrlStale('not a url', now)).toBe(false)
  })
})

describe('yt-dlp info parsing', () => {
  it('builds the yt-dlp argument list', () => {
    expect(buildYtDlpArgs('JCf7lKL1UQ4')).toEqual([
      '--no-warnings',
      '--no-playlist',
      '--skip-download',
      '-f',
      'bestaudio/best',
      '-J',
      'https://www.youtube.com/watch?v=JCf7lKL1UQ4'
    ])
  })

  it('parses the chosen audio format from yt-dlp JSON', () => {
    const parsed = parseYtDlpInfo({
      id: 'JCf7lKL1UQ4',
      title: 'Big Dawgs',
      duration: 191,
      url: 'https://rr3---sn-gwpa-5hqe6.googlevideo.com/videoplayback?expire=1',
      ext: 'webm',
      acodec: 'opus',
      abr: 139.257,
      asr: 48000,
      audio_channels: 2,
      format_id: '251',
      filesize: 3319223,
      http_headers: {
        'User-Agent': 'Mozilla/5.0 test',
        'Accept': 'text/html'
      }
    })
    expect(parsed).not.toBeNull()
    expect(parsed?.url).toBe('https://rr3---sn-gwpa-5hqe6.googlevideo.com/videoplayback?expire=1')
    expect(parsed?.format).toEqual({
      codec: 'opus',
      kbps: 139,
      sampleRateHz: 48000,
      channels: 2,
      isLossless: false,
      isDolbyAtmos: false
    })
    expect(parsed?.durationSec).toBe(191)
    expect(parsed?.client).toBe('yt-dlp')
    expect(parsed?.itag).toBe(251)
    expect(parsed?.headers['User-Agent']).toBe('Mozilla/5.0 test')
    expect(parsed?.headers['Accept']).toBe('text/html')
  })

  it('returns null when yt-dlp did not return an audio URL', () => {
    expect(parseYtDlpInfo({ id: 'x', acodec: 'opus' })).toBeNull()
    expect(parseYtDlpInfo(null)).toBeNull()
  })

  it('detects lossless codecs from yt-dlp acodec', () => {
    const flo = parseYtDlpInfo({ url: 'https://example.com/a', acodec: 'flac', abr: 900, asr: 44100 })
    expect(flo?.format.isLossless).toBe(true)
    const pcm = parseYtDlpInfo({ url: 'https://example.com/b', acodec: 'pcm_s16le' })
    expect(pcm?.format.isLossless).toBe(true)
  })

  it('extracts the last error line from yt-dlp stderr', () => {
    expect(parseYtDlpStderr('WARNING: something\nERROR: [youtube] JCf7lKL1UQ4: Video unavailable\n', 1)).toBe('[youtube] JCf7lKL1UQ4: Video unavailable')
    expect(parseYtDlpStderr('', 2)).toBe('yt-dlp exited with code 2')
  })
})
