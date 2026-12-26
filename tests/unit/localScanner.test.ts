import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const mockAppData = { dir: '' }

vi.mock('electron', () => ({
  app: {
    getPath: () => mockAppData.dir
  }
}))

import { openDatabase, closeDatabase, getDb } from '../../src/main/db/connection'
import { scanAllFolders, scanFile, localTrackId } from '../../src/main/library/LocalScanner'
import { addLocalFolder, listLocalTracks, listLocalFolders } from '../../src/main/db/repositories/localTracks'

const FIXTURES = path.resolve(__dirname, '../fixtures/audio')

beforeAll(() => {
  mockAppData.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-scanner-app-'))
  openDatabase(path.join(mockAppData.dir, 'obsidian.db'))
})

afterAll(() => {
  closeDatabase()
})

describe('LocalScanner', () => {
  it('creates a stable local id from the normalized path', () => {
    const a = localTrackId('C:\\Music\\Song.mp3')
    const b = localTrackId('c:/music/song.mp3')
    expect(a).toBe(b)
    expect(a.startsWith('local:')).toBe(true)
    expect(a.length).toBe('local:'.length + 40)
  })

  it('reads tags, cover art and durations from mp3/flac/opus/m4a/ogg fixtures', async () => {
    const files = fs.readdirSync(FIXTURES)
    const expectedTitles: Record<string, string> = {
      'Tone One.mp3': 'Test Tone One',
      'Tone Two.flac': 'Test Tone Two',
      'Tone Three.opus': 'Test Tone Three',
      'Tone Four.m4a': 'Test Tone Four',
      'Tone Five.ogg': 'Test Tone Five'
    }
    for (const file of Object.keys(expectedTitles)) {
      expect(files).toContain(file)
      const full = path.join(FIXTURES, file)
      const res = await scanFile(full, true)
      expect(res.error, `${file}: ${res.error}`).toBeUndefined()
      expect(res.added).toBe(true)
    }
    const tracks = listLocalTracks()
    expect(tracks.length).toBe(5)
    for (const t of tracks) {
      expect(t.artist).toBe('Obsidian Test')
      expect(t.album).toBe('Fixtures')
      expect(t.durationSec).toBeGreaterThan(2.5)
      expect(t.durationSec).toBeLessThan(3.6)
      expect(t.title).toMatch(/^Test Tone /)
      expect(Object.values(expectedTitles)).toContain(t.title)
      if (t.title === 'Test Tone Three' || t.title === 'Test Tone Five') {
        // ogg/opus fixtures have no embedded picture
        expect(t.artworkPath).toBeNull()
      } else {
        expect(t.artworkPath).toBeTruthy()
        expect(fs.existsSync(t.artworkPath as string)).toBe(true)
      }
    }
    expect(tracks.find((t) => t.title === 'Test Tone Two')?.albumArtist ?? 'Obsidian Test').toBe('Obsidian Test')
  })

  it('skips unchanged files on rescan unless forced', async () => {
    const file = path.join(FIXTURES, 'Tone One.mp3')
    const skip = await scanFile(file)
    expect(skip.added).toBe(false)
    const forced = await scanFile(file, true)
    expect(forced.added).toBe(true)
  })

  it('scanAllFolders indexes every supported file under registered folders', async () => {
    const db = getDb()
    db.exec('DELETE FROM local_tracks')
    db.exec('DELETE FROM local_folders')
    addLocalFolder(FIXTURES)
    const progress: number[] = []
    const result = await scanAllFolders((p) => progress.push(p.current))
    expect(result.total).toBe(5)
    expect(result.added).toBe(5)
    expect(result.errors).toBe(0)
    expect(progress.length).toBe(5)
    expect(listLocalTracks().length).toBe(5)
    expect(listLocalFolders()[0].lastScanAt).toBeGreaterThan(0)

    // Second scan skips everything
    const second = await scanAllFolders()
    expect(second.added).toBe(0)
    expect(second.skipped).toBe(5)
  })

  it('removes tracks from folders that were removed from the library', async () => {
    const tmpFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-folder-'))
    fs.copyFileSync(path.join(FIXTURES, 'Tone One.mp3'), path.join(tmpFolder, 'Extra.mp3'))
    addLocalFolder(tmpFolder)
    const result = await scanAllFolders()
    expect(result.added).toBe(1)
    expect(listLocalTracks().length).toBe(6)
    const db = getDb()
    db.prepare('DELETE FROM local_folders WHERE path = ?').run(tmpFolder)
    const cleanup = await scanAllFolders()
    expect(cleanup.removed).toBe(1)
    expect(listLocalTracks().length).toBe(5)
  })
})
