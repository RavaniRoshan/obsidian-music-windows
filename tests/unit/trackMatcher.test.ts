import { describe, expect, it } from 'vitest'
import {
  best,
  cleanTitle,
  isDistributorLabel,
  isPreviewUrl,
  isSevereMismatch,
  isTitleSimilar,
  queries,
  ranked,
  scoreCandidate,
  type TrackTarget
} from '../../src/main/sources/TrackMatcher'
import type { SourceCandidate } from '../../src/main/sources/types'

/**
 * Port of Android app/src/test/java/com/varun/obsidian/core/sources/TrackMatcherTest.kt.
 */
function cand(partial: Partial<SourceCandidate> & { trackId: string; title: string; artist: string }): SourceCandidate {
  return { durationSec: null, ...partial }
}

describe('TrackMatcher edge cases', () => {
  it('exact title and artist match', () => {
    const target: TrackTarget = { title: 'Blinding Lights', artist: 'The Weeknd', durationSec: 200 }
    const candidate = cand({ trackId: 'cand-1', title: 'Blinding Lights', artist: 'The Weeknd', durationSec: 200, isLossless: true })
    const score = scoreCandidate(candidate, target)
    expect(score).not.toBeNull()
    expect(score!).toBeGreaterThan(1000)
    expect(best([candidate], target)?.trackId).toBe('cand-1')
  })

  it('remix does not match original', () => {
    const target: TrackTarget = { title: 'Levitating', artist: 'Dua Lipa', durationSec: 203 }
    const remix = cand({ trackId: 'cand-remix', title: 'Levitating (The Blessed Madonna Remix)', artist: 'Dua Lipa', durationSec: 250 })
    expect(scoreCandidate(remix, target)).toBeNull()
  })

  it('generates search queries', () => {
    const target: TrackTarget = { title: 'Starboy (Official Music Video)', artist: 'The Weeknd feat. Daft Punk' }
    const qs = queries(target)
    expect(qs.length).toBeGreaterThan(0)
    expect(qs.some((q) => q.toLowerCase().includes('starboy'))).toBe(true)
  })

  it('duration tolerance within limit', () => {
    const target: TrackTarget = { title: 'Save Your Tears', artist: 'The Weeknd', durationSec: 215 }
    const near = cand({ trackId: 'cand-near', title: 'Save Your Tears', artist: 'The Weeknd', durationSec: 217 })
    expect(scoreCandidate(near, target)).not.toBeNull()
  })

  it('excessive duration difference rejected', () => {
    const target: TrackTarget = { title: 'Save Your Tears', artist: 'The Weeknd', durationSec: 215 }
    const far = cand({ trackId: 'cand-far', title: 'Save Your Tears', artist: 'The Weeknd', durationSec: 350 })
    expect(scoreCandidate(far, target)).toBeNull()
  })

  it('severe duration mismatch helper', () => {
    expect(isSevereMismatch(200, 204)).toBe(false)
    expect(isSevereMismatch(200, 245)).toBe(true)
    expect(isSevereMismatch(null, 200)).toBe(false)
    expect(isSevereMismatch(200, null)).toBe(false)
  })

  it('rejects 30 second preview candidates', () => {
    const target: TrackTarget = { title: 'Blinding Lights', artist: 'The Weeknd', durationSec: 200 }
    const preview = cand({ trackId: 'cand-preview', title: 'Blinding Lights', artist: 'The Weeknd', durationSec: 30 })
    expect(scoreCandidate(preview, target)).toBeNull()
    const unknownTarget: TrackTarget = { title: 'Blinding Lights', artist: 'The Weeknd' }
    expect(scoreCandidate(preview, unknownTarget)).toBeNull()
  })

  it('detects preview keywords and urls', () => {
    const target: TrackTarget = { title: 'Starboy', artist: 'The Weeknd', durationSec: 230 }
    const previewTitle = cand({ trackId: 'cand-snippet', title: 'Starboy (Preview)', artist: 'The Weeknd', durationSec: 230 })
    expect(scoreCandidate(previewTitle, target)).toBeNull()
    expect(isPreviewUrl('https://p.scdn.co/mp3-preview/abc123xyz')).toBe(true)
    expect(isPreviewUrl('https://cdns-preview-d.dzcdn.net/stream/c-d.mp3')).toBe(true)
    expect(isPreviewUrl('https://audio-preview.spotifycdn.com/test')).toBe(true)
    expect(isPreviewUrl('https://rr1---sn-oxunx-a.googlevideo.com/videoplayback')).toBe(false)
  })

  it('Hindi song does not match English song even with same duration', () => {
    const target: TrackTarget = { title: 'Hero', artist: 'Arijit Singh', durationSec: 210 }
    const english = cand({ trackId: 'cand-enrique', title: 'Hero', artist: 'Enrique Iglesias', durationSec: 210, isLossless: true })
    expect(scoreCandidate(english, target)).toBeNull()
    expect(best([english], target)).toBeNull()
  })

  it('cleans YouTube Hindi title and matches accurately', () => {
    const target: TrackTarget = {
      title: 'Kesariya - Brahmāstra | Ranbir | Alia | Pritam | Arijit Singh | Amitabh B',
      artist: 'Arijit Singh',
      durationSec: 268
    }
    expect(cleanTitle(target.title, target.artist)).toBe('Kesariya')
    const qs = queries(target)
    expect(qs.some((q) => q.toLowerCase().startsWith('kesariya'))).toBe(true)
    const valid = cand({ trackId: 'cand-kesariya-lossless', title: 'Kesariya', artist: 'Pritam, Arijit Singh', durationSec: 268, isLossless: true })
    const score = scoreCandidate(valid, target)
    expect(score).not.toBeNull()
    expect(score!).toBeGreaterThan(1000)
    expect(best([valid], target)?.trackId).toBe('cand-kesariya-lossless')
  })

  it('recognizes distributor labels', () => {
    expect(isDistributorLabel('T-Series')).toBe(true)
    expect(isDistributorLabel('Zee Music Company')).toBe(true)
    expect(isDistributorLabel('Sony Music India')).toBe(true)
    expect(isDistributorLabel('Arijit Singh')).toBe(false)
    expect(isDistributorLabel('The Weeknd')).toBe(false)
    expect(isDistributorLabel('T-Series Apna Punjab')).toBe(true)
    expect(isDistributorLabel('SonyMusicIndiaVEVO')).toBe(true)
    expect(isDistributorLabel('Zee Music Classic')).toBe(true)
    expect(isDistributorLabel('Saregama Hum Bhojpuri')).toBe(true)
    expect(isDistributorLabel('YRF Music')).toBe(true)
    expect(isDistributorLabel('Tips Official')).toBe(true)
  })

  it('distributor-label target does not match an uncredited foreign artist', () => {
    const target: TrackTarget = { title: 'Rockstar', artist: 'T-Series', durationSec: 220 }
    const english = cand({ trackId: 'cand-post-malone', title: 'Rockstar', artist: 'Post Malone', durationSec: 220, isLossless: true })
    expect(scoreCandidate(english, target)).toBeNull()
    expect(best([english], target)).toBeNull()
  })

  it('distributor-label target matches when a credited artist appears in the title', () => {
    const target: TrackTarget = { title: 'Kesariya - Brahmastra | Ranbir, Alia | Pritam, Arijit Singh', artist: 'Sony Music India', durationSec: 268 }
    const valid = cand({ trackId: 'cand-kesariya', title: 'Kesariya', artist: 'Arijit Singh, Pritam', durationSec: 268, isLossless: true })
    const score = scoreCandidate(valid, target)
    expect(score).not.toBeNull()
    expect(score!).toBeGreaterThan(1000)
    expect(best([valid], target)?.trackId).toBe('cand-kesariya')
  })

  it('blank target artist does not match foreign artist without title mention', () => {
    const target: TrackTarget = { title: 'Stay', artist: '', durationSec: 140 }
    const c = cand({ trackId: 'cand-bieber', title: 'Stay', artist: 'The Kid LAROI, Justin Bieber', durationSec: 140, isLossless: true })
    expect(scoreCandidate(c, target)).toBeNull()
  })

  it('"I am flying" by Akull only matches Akull / non-CJK candidates', () => {
    const target: TrackTarget = { title: 'I am flying', artist: 'Akull', durationSec: 175 }
    for (const q of queries(target)) expect(q.toLowerCase()).toContain('akull')

    const wrong = cand({ trackId: 'cand-wrong-flying', title: 'I am flying', artist: 'Flying Colors', durationSec: 175, isLossless: true })
    expect(scoreCandidate(wrong, target)).toBeNull()

    const cjk = cand({ trackId: 'cand-cjk', title: 'I am flying 我在飞', artist: '张三', durationSec: 175, isLossless: true })
    expect(scoreCandidate(cjk, target)).toBeNull()

    const correct = cand({ trackId: 'cand-correct-akull', title: 'I am flying', artist: 'Akull', durationSec: 175, isLossless: true })
    expect(scoreCandidate(correct, target)).not.toBeNull()
    expect(best([wrong, cjk, correct], target)?.trackId).toBe('cand-correct-akull')
  })

  it('different song by the same artist is rejected', () => {
    const target: TrackTarget = { title: 'One Dance', artist: 'Drake', durationSec: 174 }
    const other = cand({ trackId: 'cand-gods-plan', title: "God's Plan", artist: 'Drake', durationSec: 198 })
    expect(scoreCandidate(other, target)).toBeNull()
    expect(isTitleSimilar(target.title, other.title)).toBe(false)
  })

  it('cleans Spotify-style titles and matches', () => {
    const target: TrackTarget = { title: 'STAY (with Justin Bieber)', artist: 'The Kid LAROI', durationSec: 141 }
    const ytm = cand({ trackId: 'cand-stay', title: 'STAY', artist: 'The Kid LAROI, Justin Bieber', durationSec: 141 })
    const score = scoreCandidate(ytm, target)
    expect(score).not.toBeNull()
    expect(score!).toBeGreaterThan(1000)

    const remastered: TrackTarget = { title: 'Bohemian Rhapsody - Remastered 2011', artist: 'Queen', durationSec: 354 }
    const queen = cand({ trackId: 'cand-queen', title: 'Bohemian Rhapsody', artist: 'Queen', durationSec: 354 })
    const scoreQueen = scoreCandidate(queen, remastered)
    expect(scoreQueen).not.toBeNull()
    expect(scoreQueen!).toBeGreaterThan(1000)
  })

  it('isTitleSimilar helper', () => {
    expect(isTitleSimilar('Save Your Tears', 'Save Your Tears (Official Audio)')).toBe(true)
    expect(isTitleSimilar('Blinding Lights - Radio Edit', 'Blinding Lights')).toBe(true)
    expect(isTitleSimilar('STAY (with Justin Bieber)', 'STAY')).toBe(true)
    expect(isTitleSimilar('One Dance', "God's Plan")).toBe(false)
    expect(isTitleSimilar('Starboy', 'Blinding Lights')).toBe(false)
  })

  it('VEVO channel name matches artist', () => {
    const target: TrackTarget = { title: 'Blinding Lights', artist: 'The Weeknd', durationSec: 200 }
    const vevo = cand({ trackId: 'cand-vevo', title: 'Blinding Lights', artist: 'TheWeekndVEVO', durationSec: 200 })
    const score = scoreCandidate(vevo, target)
    expect(score).not.toBeNull()
    expect(score!).toBeGreaterThan(1000)
  })

  it('record label candidate with the artist in the title matches', () => {
    const target: TrackTarget = { title: 'Kesariya', artist: 'Arijit Singh', durationSec: 268 }
    const label = cand({ trackId: 'cand-tseries', title: 'Kesariya - Arijit Singh | Brahmāstra', artist: 'Sony Music India', durationSec: 268 })
    const score = scoreCandidate(label, target)
    expect(score).not.toBeNull()
    expect(score!).toBeGreaterThan(1000)
  })

  it('allows video intro drift within 75s for exact title+artist', () => {
    const target: TrackTarget = { title: 'Starboy', artist: 'The Weeknd', durationSec: 230 }
    const video = cand({ trackId: 'cand-video-intro', title: 'Starboy (Official Music Video)', artist: 'The Weeknd', durationSec: 265 })
    expect(scoreCandidate(video, target)).not.toBeNull()
  })

  it('audio duration tolerance allows 35s slack', () => {
    const target: TrackTarget = { title: 'After Hours', artist: 'The Weeknd', durationSec: 360 }
    const audio = cand({ trackId: 'cand-audio-drift', title: 'After Hours', artist: 'The Weeknd', durationSec: 388 })
    expect(scoreCandidate(audio, target)).not.toBeNull()
  })

  it('artist after pipe delimiters in candidate title matches', () => {
    const target: TrackTarget = { title: 'Kesariya', artist: 'Arijit Singh', durationSec: 268 }
    const piped = cand({
      trackId: 'cand-piped',
      title: 'Kesariya | Brahmāstra | Ranbir Kapoor | Alia Bhatt | Pritam | Arijit Singh',
      artist: 'Sony Music India',
      durationSec: 268
    })
    expect(scoreCandidate(piped, target)).not.toBeNull()
  })

  it('video intro drift up to 75s allowed', () => {
    const target: TrackTarget = { title: 'Kesariya', artist: 'Arijit Singh', durationSec: 268 }
    const video = cand({ trackId: 'cand-long-intro', title: 'Kesariya (Official Video) | Brahmāstra | Arijit Singh', artist: 'Sony Music India', durationSec: 323 })
    expect(scoreCandidate(video, target)).not.toBeNull()
  })

  it('query sanitization preserves apostrophes, handles initials and drops subtitle noise', () => {
    expect(queries({ title: "What's Next", artist: 'Drake' })).toEqual(['whats next Drake'])
    expect(queries({ title: 'Nila Paithale (From "Olympian Anthony Aadam")', artist: 'K.J • Yesudas' })).toEqual(['nila paithale K.J Yesudas'])
    expect(cleanTitle('Woman John Lennon Subtitulada en espanol', 'Mar Marquez')).toBe('Woman John Lennon')
    expect(queries({ title: 'Start Wit Me (feat. Gunna)', artist: 'Roddy Ricch' })).toEqual(['start wit me Roddy Ricch'])
  })

  it('ranks Hi-Res Lossless over 16-bit Lossless over lossy', () => {
    const target: TrackTarget = { title: 'Random Access Memories', artist: 'Daft Punk', durationSec: 240 }
    const aac = cand({ trackId: 'aac', title: 'Random Access Memories', artist: 'Daft Punk', durationSec: 240, isLossless: false, sourceQuality: 'HIGH' })
    const cd16 = cand({ trackId: 'cd16', title: 'Random Access Memories', artist: 'Daft Punk', durationSec: 240, isLossless: true, sourceQuality: 'LOSSLESS' })
    const hires = cand({ trackId: 'hires24', title: 'Random Access Memories', artist: 'Daft Punk', durationSec: 240, isLossless: true, sourceQuality: 'HI_RES_LOSSLESS' })
    expect(ranked([aac, cd16, hires], target).map((c) => c.trackId)).toEqual(['hires24', 'cd16', 'aac'])
  })

  it('matches underscore-styled titles and enforces ISRC when both sides have it', () => {
    const target: TrackTarget = { title: 'Blinding Lights', artist: 'The Weeknd', durationSec: 200, isrc: 'USUG11904206' }
    const underscore = cand({ trackId: 'u1', title: 'The_Weeknd_-_Blinding_Lights_(Official_Audio)', artist: 'The_Weeknd', durationSec: 201, isrc: 'USUG11904206' })
    const wrongIsrc = { ...underscore, trackId: 'u2', isrc: 'USUG11900000' }
    expect(scoreCandidate(underscore, target)).not.toBeNull()
    expect(scoreCandidate(wrongIsrc, target)).toBeNull()
  })
})
