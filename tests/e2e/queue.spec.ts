import { test, expect, _electron as electron } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const projectRoot = path.resolve(__dirname, '../..')
const fixtures = path.join(projectRoot, 'tests', 'fixtures', 'audio')
const ffmpegStatic = path.join(projectRoot, 'node_modules', 'ffmpeg-static', 'ffmpeg.exe')

function ffmpeg(): string {
  return fs.existsSync(ffmpegStatic) ? ffmpegStatic : 'ffmpeg'
}

function generateTone(dir: string, fileName: string, seconds: number, freq: number): void {
  const out = path.join(dir, fileName)
  const res = spawnSync(
    ffmpeg(),
    ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=${freq}:duration=${seconds}`, '-c:a', 'libmp3lame', '-b:a', '128k',
      '-metadata', `title=${path.basename(fileName, '.mp3')}`, '-metadata', 'artist=Obsidian Test', '-metadata', 'album=Fixtures', out],
    { encoding: 'utf8' }
  )
  if (res.status !== 0) throw new Error('ffmpeg failed: ' + res.stderr)
}

function freshUserData(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-queue-ud-'))
}

test.describe('Queue, crossfade and sleep timer', () => {
  test('shuffle plays every track exactly once before stopping', async () => {
    const userData = freshUserData()
    const electronApp = await electron.launch({
      args: ['.'],
      cwd: projectRoot,
      env: { ...process.env, OBSIDIAN_USER_DATA: userData, NODE_ENV: 'production' }
    })
    const window = await electronApp.firstWindow()
    const errors: string[] = []
    window.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`))
    window.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`)
    })
    try {
      await window.waitForLoadState('domcontentloaded')
      await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })
      await window.evaluate(async (folder) => {
        await window.obsidian.invoke('library:addFolder', { folderPath: folder })
        await window.obsidian.invoke('library:scan', { force: true })
      }, fixtures)
      await window.reload()
      await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })

      // Turn shuffle on before starting a queue
      await window.evaluate(() => window.__obsidianStores.player.getState().toggleShuffle())
      expect(await window.evaluate(() => window.__obsidianStores.player.getState().shuffle)).toBe(true)

      // Start playing from the library
      await window.getByRole('navigation').getByRole('button', { name: 'Library', exact: true }).click()
      await window.getByTitle('Play Test Tone One').first().click()
      await window.waitForFunction(
        () => {
          const audio = document.getElementById('obsidian-audio') as HTMLAudioElement | null
          return !!audio && !audio.paused && audio.currentTime > 0.1
        },
        undefined,
        { timeout: 20_000 }
      )

      const initial = (await window.evaluate(() => {
        const s = window.__obsidianStores.player.getState()
        return { queue: s.queue.map((t) => t.videoId), index: s.index, current: s.currentTrack?.videoId, sourceType: s.sourceType }
      })) as { queue: string[]; index: number; current: string; sourceType: string }
      expect(initial.sourceType).toBe('LOCAL')
      expect(initial.queue.length).toBe(5)
      expect(new Set(initial.queue).size).toBe(5)
      expect(initial.queue[initial.index]).toBe(initial.current)

      const visited: string[] = [initial.current]
      for (let i = 0; i < 4; i++) {
        await window.evaluate(async () => {
          await window.__obsidianStores.player.getState().next()
        })
        const cur = (await window.evaluate(() => window.__obsidianStores.player.getState().currentTrack?.videoId)) as string
        visited.push(cur)
      }
      expect(visited.length).toBe(5)
      expect(new Set(visited).size).toBe(5)

      // The cycle is exhausted: with repeat off and a bounded source, playback stops
      await window.evaluate(async () => {
        await window.__obsidianStores.player.getState().next()
      })
      const after = (await window.evaluate(() => {
        const s = window.__obsidianStores.player.getState()
        return { isPlaying: s.isPlaying, index: s.index, current: s.currentTrack?.videoId, positionMs: s.positionMs }
      })) as { isPlaying: boolean; index: number; current: string; positionMs: number }
      expect(after.isPlaying).toBe(false)
      expect(after.positionMs).toBe(0)
      expect(after.current).toBe(visited[4])

      // Repeat all wraps back to the start of a new shuffle cycle
      await window.evaluate(() => {
        const s = window.__obsidianStores.player.getState()
        s.cycleRepeat() // off -> all
        s.cycleRepeat() // all -> one
        s.cycleRepeat() // one -> off
        s.cycleRepeat() // off -> all
      })
      expect(await window.evaluate(() => window.__obsidianStores.player.getState().repeat)).toBe('all')
      await window.evaluate(async () => {
        await window.__obsidianStores.player.getState().next()
      })
      const wrapped = (await window.evaluate(() => {
        const s = window.__obsidianStores.player.getState()
        return { isPlaying: s.isPlaying, current: s.currentTrack?.videoId, queue: s.queue.map((t) => t.videoId) }
      })) as { isPlaying: boolean; current: string; queue: string[] }
      expect(wrapped.isPlaying).toBe(true)
      expect(new Set(wrapped.queue).size).toBe(5)

      expect(errors, errors.join('\n')).toEqual([])
    } finally {
      await electronApp.close()
    }
  })

  test('crossfade fades into the next track before the current track ends', async () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-crossfade-'))
    generateTone(folder, 'Cross One.mp3', 10, 440)
    generateTone(folder, 'Cross Two.mp3', 10, 550)
    const userData = freshUserData()
    const electronApp = await electron.launch({
      args: ['.'],
      cwd: projectRoot,
      env: { ...process.env, OBSIDIAN_USER_DATA: userData, NODE_ENV: 'production' }
    })
    const window = await electronApp.firstWindow()
    const errors: string[] = []
    window.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`))
    window.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`)
    })
    try {
      await window.waitForLoadState('domcontentloaded')
      await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })
      await window.evaluate(async (root) => {
        await window.obsidian.invoke('library:addFolder', { folderPath: root })
        await window.obsidian.invoke('library:scan', { force: true })
        await window.obsidian.invoke('settings:set', { key: 'crossfade_enabled', value: true })
        await window.obsidian.invoke('settings:set', { key: 'crossfade_duration', value: 2 })
      }, folder)
      await window.reload()
      await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })

      await window.getByRole('navigation').getByRole('button', { name: 'Library', exact: true }).click()
      await expect(window.getByTitle('Play Cross One')).toBeVisible({ timeout: 20_000 })
      await window.getByTitle('Play Cross One').click()
      await window.waitForFunction(
        () => {
          const audio = document.getElementById('obsidian-audio') as HTMLAudioElement | null
          return !!audio && !audio.paused && audio.currentTime > 0.1
        },
        undefined,
        { timeout: 20_000 }
      )

      // During the fade both elements play: the outgoing one dips in volume while the standby rises.
      await window.waitForFunction(
        () => {
          const active = document.getElementById('obsidian-audio') as HTMLAudioElement | null
          const standby = document.getElementById('obsidian-audio-standby') as HTMLAudioElement | null
          if (!active || !standby) return false
          return !standby.paused && standby.currentTime > 0.05 && standby.volume > 0.05 && active.volume < 0.98 && active.volume > 0.02
        },
        undefined,
        { timeout: 25_000, polling: 30 }
      )

      // After the fade completes, the next track is current and playing
      await window.waitForFunction(
        () => window.__obsidianStores.player.getState().currentTrack?.title === 'Cross Two',
        undefined,
        { timeout: 15_000 }
      )
      const state = (await window.evaluate(() => {
        const s = window.__obsidianStores.player.getState()
        return { current: s.currentTrack?.title, isPlaying: s.isPlaying, index: s.index }
      })) as { current: string; isPlaying: boolean; index: number }
      expect(state.current).toBe('Cross Two')
      expect(state.isPlaying).toBe(true)
      expect(state.index).toBe(1)
      await expect(window.locator('footer').getByText('Cross Two')).toBeVisible()

      expect(errors, errors.join('\n')).toEqual([])
    } finally {
      await electronApp.close()
    }
  })

  test('sleep timer pauses playback after the duration and at end of track', async () => {
    const userData = freshUserData()
    const electronApp = await electron.launch({
      args: ['.'],
      cwd: projectRoot,
      env: { ...process.env, OBSIDIAN_USER_DATA: userData, NODE_ENV: 'production' }
    })
    const window = await electronApp.firstWindow()
    try {
      await window.waitForLoadState('domcontentloaded')
      await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })
      await window.evaluate(async (folder) => {
        await window.obsidian.invoke('library:addFolder', { folderPath: folder })
        await window.obsidian.invoke('library:scan', { force: true })
        // disable crossfade so the end-of-track check is deterministic
        await window.obsidian.invoke('settings:set', { key: 'crossfade_enabled', value: false })
      }, fixtures)
      await window.reload()
      await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })
      await window.getByRole('navigation').getByRole('button', { name: 'Library', exact: true }).click()
      await window.getByTitle('Play Test Tone One').first().click()
      await window.waitForFunction(
        () => {
          const audio = document.getElementById('obsidian-audio') as HTMLAudioElement | null
          return !!audio && !audio.paused && audio.currentTime > 0.1
        },
        undefined,
        { timeout: 20_000 }
      )

      // 1.2s timer pauses playback
      await window.evaluate(() => window.__obsidianStores.player.getState().startSleepTimer(1200))
      expect(await window.evaluate(() => window.__obsidianStores.player.getState().sleepTimerActive)).toBe(true)
      await window.waitForFunction(() => window.__obsidianStores.player.getState().isPlaying === false, undefined, { timeout: 5000 })
      expect(await window.evaluate(() => window.__obsidianStores.player.getState().sleepTimerActive)).toBe(false)

      // Resume, then end-of-track timer stops without advancing to the next track
      await window.evaluate(async () => {
        await window.__obsidianStores.player.getState().togglePlay()
      })
      await window.waitForFunction(() => window.__obsidianStores.player.getState().isPlaying === true, undefined, { timeout: 5000 })
      const indexBefore = (await window.evaluate(() => window.__obsidianStores.player.getState().index)) as number
      await window.evaluate(() => window.__obsidianStores.player.getState().startSleepTimerEndOfTrack())
      await window.waitForFunction(() => window.__obsidianStores.player.getState().isPlaying === false, undefined, { timeout: 15_000 })
      const after = (await window.evaluate(() => {
        const s = window.__obsidianStores.player.getState()
        return { index: s.index, sleepTimerActive: s.sleepTimerActive }
      })) as { index: number; sleepTimerActive: boolean }
      expect(after.index).toBe(indexBefore)
      expect(after.sleepTimerActive).toBe(false)
    } finally {
      await electronApp.close()
    }
  })
})
