import { describe, expect, it } from 'vitest'
import { createTrackKey, formatViews, isMetadataNoiseToken, normalizeArtist, normalizeTitle, parseSubtitleArtistAndViews } from '../../src/main/sources/TrackNormalizer'

/**
 * Mirrors Android app/src/test/java/com/varun/obsidian/core/utils/TrackNormalizerTest.kt
 * so the Windows port keeps identical normalization behaviour.
 */
describe('TrackNormalizer', () => {
  it('normalizeTitle strips video and feature tags', () => {
    expect(normalizeTitle('Blinding Lights (Official Music Video)')).toBe('blinding lights')
    expect(normalizeTitle('Blinding Lights [Official Video]')).toBe('blinding lights')
    expect(normalizeTitle('Blinding Lights (Official Audio)')).toBe('blinding lights')
    expect(normalizeTitle('Blinding Lights (Audio)')).toBe('blinding lights')
    expect(normalizeTitle('Blinding Lights (Lyrics)')).toBe('blinding lights')
    expect(normalizeTitle('STAY (feat. Justin Bieber)')).toBe('stay')
    expect(normalizeTitle('STAY [ft. Justin Bieber]')).toBe('stay')
    expect(normalizeTitle('INDUSTRY BABY feat. Jack Harlow')).toBe('industry baby')
  })

  it('normalizeArtist strips topic, vevo and feature tags', () => {
    expect(normalizeArtist('The Weeknd - Topic')).toBe('the weeknd')
    expect(normalizeArtist('The Weeknd - topic')).toBe('the weeknd')
    expect(normalizeArtist('The Weeknd VEVO')).toBe('the weeknd')
    expect(normalizeArtist('The Weeknd feat. Daft Punk')).toBe('the weeknd')
    expect(normalizeArtist('the weeknd')).toBe('the weeknd')
  })

  it('createTrackKey matches identical songs across audio and video sources', () => {
    const audioKey = createTrackKey('Blinding Lights (Audio)', 'The Weeknd - Topic')
    const videoKey = createTrackKey('Blinding Lights (Official Music Video)', 'The Weeknd')
    const cleanKey = createTrackKey('Blinding Lights', 'The Weeknd')
    expect(audioKey).toBe(cleanKey)
    expect(videoKey).toBe(cleanKey)
  })

  it('parseSubtitleArtistAndViews extracts clean artist name and views from card subtitles', () => {
    expect(parseSubtitleArtistAndViews('Song • 1.2M views • The Weeknd')).toEqual({ artist: 'The Weeknd', views: 1_200_000 })
    expect(parseSubtitleArtistAndViews('Video • 45M views • Ed Sheeran')).toEqual({ artist: 'Ed Sheeran', views: 45_000_000 })
    expect(parseSubtitleArtistAndViews('Song • Taylor Swift')).toEqual({ artist: 'Taylor Swift', views: 0 })
    expect(parseSubtitleArtistAndViews('The Weeknd • 2.5B views')).toEqual({ artist: 'The Weeknd', views: 2_500_000_000 })
    expect(parseSubtitleArtistAndViews('song . Artist name . plays')).toEqual({ artist: 'Artist name', views: 0 })
    expect(parseSubtitleArtistAndViews('Song • The Weeknd • 120M plays')).toEqual({ artist: 'The Weeknd', views: 120_000_000 })
    expect(parseSubtitleArtistAndViews('Song - Drake - 50M views')).toEqual({ artist: 'Drake', views: 50_000_000 })
    expect(parseSubtitleArtistAndViews('Song • 142M views • 3:21')).toEqual({ artist: '', views: 142_000_000 })
    expect(parseSubtitleArtistAndViews('3 years ago • 900K plays')).toEqual({ artist: '', views: 900_000 })
  })

  it('isMetadataNoiseToken flags views, durations, years, and media labels', () => {
    expect(isMetadataNoiseToken('142M views')).toBe(true)
    expect(isMetadataNoiseToken('12K plays')).toBe(true)
    expect(isMetadataNoiseToken('Song')).toBe(true)
    expect(isMetadataNoiseToken('2025')).toBe(true)
    expect(isMetadataNoiseToken('3:45')).toBe(true)
    expect(isMetadataNoiseToken('Karan Aujla')).toBe(false)
  })

  it('formatViews produces concise clean representation', () => {
    expect(formatViews(1_200_000)).toBe('1.2M views')
    expect(formatViews(45_000_000)).toBe('45.0M views')
    expect(formatViews(2_500_000_000)).toBe('2.5B views')
    expect(formatViews(850)).toBe('850 views')
    expect(formatViews(0)).toBe('')
  })
})
