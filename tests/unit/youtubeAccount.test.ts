import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Innertube } from 'youtubei.js'

const mockApp = vi.hoisted(() => ({ userData: '' }))
vi.mock('electron', () => ({
  app: {
    getPath: () => mockApp.userData,
    isPackaged: false,
    getAppPath: () => process.cwd()
  },
  session: {}
}))

// Mock youtubei.js so library sync can be tested without network
const mockMusic = vi.hoisted(() => ({
  browse: new Map<string, unknown>(),
  playlists: new Map<string, unknown>(),
  created: 0
}))
vi.mock('youtubei.js', () => ({
  Innertube: {
    create: async () => {
      mockMusic.created++
      return {
        actions: {
          execute: async (_endpoint: string, payload: { browseId?: string; continuation?: string }) => {
            const key = payload.continuation ? `C:${payload.continuation}` : `B:${payload.browseId}`
            if (mockMusic.browse.has(key)) return mockMusic.browse.get(key)
            return { type: 'Message', text: 'not found' }
          }
        },
        music: {
          getPlaylist: async (id: string) => {
            if (mockMusic.playlists.has(id)) return mockMusic.playlists.get(id)
            if (mockMusic.playlists.has(id.replace(/^VL/, ''))) return mockMusic.playlists.get(id.replace(/^VL/, ''))
            throw new Error('no playlist')
          }
        },
        session: { player: null }
      } as unknown as Innertube
    }
  }
}))

import {
  buildCookieHeader,
  extractSapisid,
  generateSapisidHash,
  getAccount,
  getAccountPublic,
  getActiveCookie,
  hasApiSid,
  hasValidSessionCookie,
  initYouTubeAccount,
  markSessionExpired,
  parseAccountMenuJson,
  saveAccount,
  signOut
} from '../../src/main/account/YouTubeAccountManager'
import { parseYtcfgProbe } from '../../src/main/windows/youtubeLogin'
import { collectMusicNodes, syncYouTubeLibrary } from '../../src/main/imports/YouTubeLibrarySync'
import { openDatabase, closeDatabase, getDb } from '../../src/main/db/connection'
import { listPlaylists, listTracks } from '../../src/main/db/repositories/playlists'

const REALISTIC_COOKIE =
  'VISITOR_INFO1_LIVE=abcdef; SAPISID=abc123def456; __Secure-3PAPISID=xyz789; SID=sid1; HSID=hsid1; SSID=ssid1; APISID=apisid1; PREF=hl=en; LOGIN_INFO=logininfo'

const ACCOUNT_MENU_JSON = JSON.stringify({
  header: { musicVisualHeaderRenderer: { foregroundThumbnail: { musicThumbnailRenderer: {} } } },
  contents: {
    singleColumnBrowseResultsRenderer: {
      tabs: [
        {
          tabRenderer: {
            content: {
              sectionListRenderer: {
                contents: [
                  {
                    musicAccountHeaderRenderer: {
                      activeAccountHeaderRenderer: {
                        accountName: { runs: [{ text: 'Test ' }, { text: 'User' }] },
                        email: { runs: [{ text: 'test.user@example.com' }] },
                        accountPhoto: {
                          thumbnails: [
                            { url: '//lh3.googleusercontent.com/avatar-small', width: 88, height: 88 },
                            { url: 'https://lh3.googleusercontent.com/avatar-big', width: 176, height: 176 }
                          ]
                        }
                      }
                    }
                  }
                ]
              }
            }
          }
        }
      ]
    }
  }
})

describe('YouTube account cookie helpers (port of UserAccountManager)', () => {
  it('hasApiSid accepts SAPISID and the secure variants', () => {
    expect(hasApiSid(REALISTIC_COOKIE)).toBe(true)
    expect(hasApiSid('__Secure-3PAPISID=value; PREF=hl=en')).toBe(true)
    expect(hasApiSid('__Secure-1PAPISID=value')).toBe(true)
    expect(hasApiSid('PREF=hl=en; VISITOR_INFO1_LIVE=abc')).toBe(false)
    expect(hasApiSid('SAPISID=')).toBe(false)
    expect(hasApiSid('')).toBe(false)
  })

  it('extractSapisid prefers SAPISID, then __Secure-3PAPISID, then __Secure-1PAPISID', () => {
    expect(extractSapisid(REALISTIC_COOKIE)).toBe('abc123def456')
    expect(extractSapisid('__Secure-3PAPISID=three; __Secure-1PAPISID=one')).toBe('three')
    expect(extractSapisid('__Secure-1PAPISID=one')).toBe('one')
    expect(extractSapisid('PREF=hl=en')).toBeNull()
    expect(extractSapisid('')).toBeNull()
  })

  it('generateSapisidHash produces SAPISIDHASH <ts>_<sha1(ts sapisid origin)>', () => {
    const now = 1_700_000_000_000
    const hash = generateSapisidHash('abc123def456', 'https://music.youtube.com', now)
    const expectedDigest = crypto.createHash('sha1').update('1700000000 abc123def456 https://music.youtube.com').digest('hex')
    expect(hash).toBe(`SAPISIDHASH 1700000000_${expectedDigest}`)
    expect(hash).toMatch(/^SAPISIDHASH \d+_[0-9a-f]{40}$/)
  })

  it('buildCookieHeader dedupes names and skips empty values', () => {
    expect(buildCookieHeader([{ name: 'A', value: '1' }, { name: 'A', value: '2' }, { name: 'B', value: '' }, { name: 'C', value: '3' }])).toBe('A=1; C=3')
    expect(buildCookieHeader([])).toBe('')
  })
})

describe('parseAccountMenuJson', () => {
  it('extracts name, email and the largest avatar URL (https-prefixed)', () => {
    const info = parseAccountMenuJson(ACCOUNT_MENU_JSON)
    expect(info).toEqual({ name: 'Test User', email: 'test.user@example.com', avatarUrl: 'https://lh3.googleusercontent.com/avatar-big' })
  })
  it('handles simpleText fields and missing avatar', () => {
    const json = JSON.stringify({
      body: {
        activeAccountHeaderRenderer: {
          accountName: { simpleText: 'Simple Name' },
          email: { simpleText: 'simple@example.com' },
          channelHandle: { runs: [{ text: '@handle' }] }
        }
      }
    })
    expect(parseAccountMenuJson(json)).toEqual({ name: 'Simple Name', email: 'simple@example.com', avatarUrl: '' })
  })
  it('returns null for signed-out or invalid payloads', () => {
    expect(parseAccountMenuJson('{}')).toBeNull()
    expect(parseAccountMenuJson(JSON.stringify({ activeAccountHeaderRenderer: {} }))).toBeNull()
    expect(parseAccountMenuJson('not json')).toBeNull()
    expect(parseAccountMenuJson('')).toBeNull()
  })
})

describe('parseYtcfgProbe', () => {
  it('parses logged-in state and ids', () => {
    expect(parseYtcfgProbe('{"loggedIn":"true","visitorData":"Cgt","clientVersion":"1.20260707","authUser":"0","pageId":"12345"}')).toEqual({
      loggedIn: true,
      visitorData: 'Cgt',
      clientVersion: '1.20260707',
      authUser: '0',
      pageId: '12345'
    })
  })
  it('maps null/empty/"null" to null and loggedIn false', () => {
    expect(parseYtcfgProbe('{"loggedIn":"false","visitorData":null,"clientVersion":"null","authUser":"","pageId":null}')).toEqual({
      loggedIn: false,
      visitorData: null,
      clientVersion: null,
      authUser: null,
      pageId: null
    })
  })
  it('returns null for invalid probes', () => {
    expect(parseYtcfgProbe(null)).toBeNull()
    expect(parseYtcfgProbe('')).toBeNull()
    expect(parseYtcfgProbe('not json')).toBeNull()
    expect(parseYtcfgProbe('null')).toBeNull()
  })
})

describe('account persistence', () => {
  let dir = ''
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-account-'))
    mockApp.userData = dir
    initYouTubeAccount(dir)
    signOut()
  })

  it('saves, reloads and exposes account state', () => {
    expect(getAccountPublic()).toEqual({ signedIn: false, name: '', email: '', avatarUrl: '', needsRelogin: false })
    expect(hasValidSessionCookie()).toBe(false)
    saveAccount({ name: 'Tester', email: 't@example.com', avatarUrl: 'https://a/b.png', cookie: REALISTIC_COOKIE, authUser: '0', pageId: null, visitorData: 'v1' })
    expect(getAccountPublic()).toEqual({ signedIn: true, name: 'Tester', email: 't@example.com', avatarUrl: 'https://a/b.png', needsRelogin: false })
    expect(hasValidSessionCookie()).toBe(true)
    expect(getActiveCookie()).toBe(REALISTIC_COOKIE)
    const file = path.join(dir, 'youtube-session.json')
    expect(fs.existsSync(file)).toBe(true)
    const saved = JSON.parse(fs.readFileSync(file, 'utf8')) as { cookie: string; name: string; visitorData: string }
    expect(saved.cookie).toBe(REALISTIC_COOKIE)
    expect(saved.name).toBe('Tester')
    expect(saved.visitorData).toBe('v1')

    // reload from disk in a fresh init
    initYouTubeAccount(dir)
    expect(getAccount()?.name).toBe('Tester')
    expect(getAccount()?.cookie).toBe(REALISTIC_COOKIE)
    expect(getAccount()?.authUser).toBe('0')
  })

  it('marks the session expired and refuses the cookie until re-login', () => {
    saveAccount({ name: 'Tester', email: '', avatarUrl: '', cookie: REALISTIC_COOKIE })
    markSessionExpired('rejected by multiple clients')
    expect(getAccountPublic()).toMatchObject({ signedIn: false, needsRelogin: true, name: 'Tester' })
    expect(hasValidSessionCookie()).toBe(false)
    expect(getActiveCookie()).toBeNull()
    // the cookie stays saved on disk so a re-login can refresh it
    initYouTubeAccount(dir)
    expect(getAccount()?.needsRelogin).toBe(true)
    expect(getAccount()?.cookie).toBe(REALISTIC_COOKIE)
  })

  it('treats a cookie without SAPISID as needing re-login on load', () => {
    fs.writeFileSync(path.join(dir, 'youtube-session.json'), JSON.stringify({ cookie: 'PREF=hl=en', name: 'Bad', needsRelogin: false }), 'utf8')
    initYouTubeAccount(dir)
    expect(getAccount()?.needsRelogin).toBe(true)
    expect(getAccountPublic().signedIn).toBe(false)
  })

  it('signOut removes the saved session file', () => {
    saveAccount({ name: 'Tester', email: '', avatarUrl: '', cookie: REALISTIC_COOKIE })
    signOut()
    expect(getAccount()).toBeNull()
    expect(fs.existsSync(path.join(dir, 'youtube-session.json'))).toBe(false)
    expect(getAccountPublic().signedIn).toBe(false)
  })
})

describe('collectMusicNodes walker', () => {
  const makeItem = (id: string, title: string, itemType: string) => ({
    type: itemType === 'playlist' ? 'MusicTwoRowItem' : 'MusicResponsiveListItem',
    id,
    title,
    item_type: itemType,
    endpoint: { type: 'NavigationEndpoint', payload: { videoId: id }, on_tap: { cycle: true } },
    menu: { type: 'Menu', items: [{ type: 'MusicResponsiveListItem', id: 'menu-item-should-be-skipped' }] },
    thumbnail: [{ url: 'x' }]
  })

  it('finds responsive and two-row items under nested contents and collects continuations', () => {
    const root = {
      contents: {
        type: 'SectionList',
        contents: [
          {
            type: 'MusicShelf',
            title: 'Liked',
            continuation: 'TOKEN_PAGE_2',
            contents: [makeItem('aaaaaaaaaaa', 'Song A', 'song'), makeItem('bbbbbbbbbbb', 'Song B', 'video')]
          },
          {
            type: 'MusicCarouselShelf',
            contents: [{ type: 'MusicTwoRowItem', id: 'VLPL123', title: 'My Playlist', item_type: 'playlist', thumbnail: [] }]
          }
        ]
      }
    }
    const { items, continuations } = collectMusicNodes(root)
    expect(items.map((i) => i.id)).toEqual(['aaaaaaaaaaa', 'bbbbbbbbbbb', 'VLPL123'])
    expect(continuations).toEqual(['TOKEN_PAGE_2'])
    // skipped endpoint / menu subtree
    expect(items.some((i) => i.id === 'menu-item-should-be-skipped')).toBe(false)
  })

  it('survives cyclic objects', () => {
    const a: Record<string, unknown> = { type: 'SectionList', contents: [] }
    const b: Record<string, unknown> = { type: 'MusicShelf', contents: [a] }
    a.contents = [b]
    const { items } = collectMusicNodes(a)
    expect(items).toEqual([])
  })
})

describe('syncYouTubeLibrary (mocked YouTube Music client)', () => {
  let dir = ''

  beforeAll(() => {
    dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-sync-')), 'obsidian.db')
    openDatabase(dir)
  })
  afterAll(() => closeDatabase())
  beforeEach(() => {
    signOut()
    const db = getDb()
    for (const t of ['playlist_tracks', 'playlists']) db.exec(`DELETE FROM ${t}`)
    mockMusic.browse.clear()
    mockMusic.playlists.clear()
    initYouTubeAccount(fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-sync-acc-')))
  })

  it('refuses to sync without a signed-in session', async () => {
    await expect(syncYouTubeLibrary({ force: true })).rejects.toThrow(/Sign in to YouTube Music first/)
  })

  it('imports liked songs and user playlists, then refreshes them on the second sync', async () => {
    saveAccount({ name: 'Tester', email: '', avatarUrl: '', cookie: REALISTIC_COOKIE })

    // FEmusic_liked_videos page 1 with a continuation token, page 2 with one more song
    mockMusic.browse.set('B:FEmusic_liked_videos', {
      contents: {
        type: 'SectionList',
        contents: [
          {
            type: 'MusicShelf',
            continuation: 'PAGE2',
            contents: [
              { type: 'MusicResponsiveListItem', id: 'aaaaaaaaaaa', title: 'Liked One', artists: [{ name: 'Artist A' }], duration: { seconds: 200 }, item_type: 'song' },
              { type: 'MusicResponsiveListItem', id: 'bbbbbbbbbbb', title: 'Liked Two', artists: [{ name: 'Artist B' }], duration: { seconds: 180 }, item_type: 'song' }
            ]
          }
        ]
      }
    })
    mockMusic.browse.set('C:PAGE2', {
      contents: {
        type: 'MusicShelf',
        contents: [
          { type: 'MusicResponsiveListItem', id: 'ccccccccccc', title: 'Liked Three', artists: [{ name: 'Artist C' }], duration: { seconds: 210 }, item_type: 'song' },
          // duplicates and non-music items are ignored
          { type: 'MusicResponsiveListItem', id: 'aaaaaaaaaaa', title: 'Liked One', artists: [{ name: 'Artist A' }], item_type: 'song' }
        ]
      }
    })
    // Library landing: two playlists (one is the system liked playlist "VLLM"/"LM" which must be skipped)
    mockMusic.browse.set('B:FEmusic_library_landing', {
      contents: {
        type: 'SectionList',
        contents: [
          {
            type: 'MusicCarouselShelf',
            contents: [
              { type: 'MusicTwoRowItem', id: 'VLLM', title: 'Liked Music', item_type: 'playlist' },
              { type: 'MusicTwoRowItem', id: 'VLPLaaaaaaaaaaaaaaaaaaaaaa', title: 'Road Trip', item_type: 'playlist', thumbnail: [{ url: 'https://img/pl1.jpg', width: 544, height: 544 }] },
              { type: 'MusicTwoRowItem', id: 'VLPLbbbbbbbbbbbbbbbbbbbbbb', title: 'Chill', item_type: 'playlist', thumbnail: [] }
            ]
          }
        ]
      }
    })
    mockMusic.playlists.set('PLaaaaaaaaaaaaaaaaaaaaaa', {
      header: {
        title: { toString: () => 'Road Trip' },
        thumbnail: { contents: [{ url: 'https://img/pl1.jpg', width: 544, height: 544 }] }
      },
      items: [
        { type: 'MusicResponsiveListItem', id: 'aaaaaaaaaaa', title: 'Liked One', artists: [{ name: 'Artist A' }], duration: { seconds: 200 }, item_type: 'song' },
        { type: 'MusicResponsiveListItem', id: 'ddddddddddd', title: 'Road Track', artists: [{ name: 'Artist D' }], duration: { seconds: 190 }, item_type: 'song' }
      ]
    })
    mockMusic.playlists.set('PLbbbbbbbbbbbbbbbbbbbbbb', {
      header: { title: { toString: () => 'Chill' } },
      items: [{ type: 'MusicResponsiveListItem', id: 'eeeeeeeeeee', title: 'Chill Track', artists: [{ name: 'Artist E' }], duration: { seconds: 240 }, item_type: 'song' }]
    })

    const result = await syncYouTubeLibrary({ force: true })
    console.log('SYNC RESULT', JSON.stringify(result))
    expect(result.likedTotal).toBe(3)
    expect(result.likedAdded).toBe(3)
    expect(result.playlistsImported).toBe(2)
    expect(result.playlistsRefreshed).toBe(0)
    expect(result.playlistsFailed).toBe(0)
    expect(result.errors).toEqual([])
    expect(result.totalTracks).toBe(6)

    const playlists = listPlaylists()
    const liked = playlists.find((p) => p.isLikedSongs)!
    expect(listTracks(liked.id).map((t) => t.videoId)).toEqual(['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc'])
    const road = playlists.find((p) => p.spotifyPlaylistId === 'yt:PLaaaaaaaaaaaaaaaaaaaaaa')!
    expect(road.name).toBe('Road Trip')
    expect(road.coverArtUrl).toBe('https://img/pl1.jpg')
    expect(listTracks(road.id).map((t) => t.videoId)).toEqual(['aaaaaaaaaaa', 'ddddddddddd'])
    const chill = playlists.find((p) => p.spotifyPlaylistId === 'yt:PLbbbbbbbbbbbbbbbbbbbbbb')!
    expect(listTracks(chill.id).map((t) => t.title)).toEqual(['Chill Track'])
    // system "Liked Music" playlist was skipped
    expect(playlists.length).toBe(3)

    // Second sync: liked songs are deduplicated, playlists refreshed
    const result2 = await syncYouTubeLibrary({ force: true })
    expect(result2.likedAdded).toBe(0)
    expect(result2.playlistsImported).toBe(0)
    expect(result2.playlistsRefreshed).toBe(2)
    expect(listTracks(liked.id).length).toBe(3)
    expect(listTracks(road.id).length).toBe(2)
  })
})
