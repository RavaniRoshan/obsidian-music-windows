import { test, expect, _electron as electron } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const projectRoot = path.resolve(__dirname, '../..')
const ffmpegStatic = path.join(projectRoot, 'node_modules', 'ffmpeg-static', 'ffmpeg.exe')

function generateTone(dir: string, fileName: string, seconds: number, freq: number): void {
  const out = path.join(dir, fileName)
  const res = spawnSync(
    fs.existsSync(ffmpegStatic) ? ffmpegStatic : 'ffmpeg',
    ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=${freq}:duration=${seconds}`, '-c:a', 'libmp3lame', '-b:a', '128k',
      '-metadata', `title=${path.basename(fileName, '.mp3')}`, '-metadata', 'artist=Obsidian Test', out],
    { encoding: 'utf8' }
  )
  if (res.status !== 0) throw new Error('ffmpeg failed: ' + res.stderr)
}

test.describe('AutoMix transitions', () => {
  test('AutoMix uses the equal-power curve and plays the next track (analysis off → fallback time)', async () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-automix-'))
    generateTone(folder, 'Mix One.mp3', 10, 440)
    generateTone(folder, 'Mix Two.mp3', 10, 550)
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-automix-ud-'))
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
        await window.obsidian.invoke('settings:set', { key: 'automix_enabled', value: true })
        await window.obsidian.invoke('settings:set', { key: 'automix_analysis_enabled', value: false })
        await window.obsidian.invoke('settings:set', { key: 'automix_transition_time', value: 3 })
      }, folder)
      await window.reload()
      await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })

      await window.getByRole('navigation').getByRole('button', { name: 'Library', exact: true }).click()
      await expect(window.getByTitle('Play Mix One')).toBeVisible({ timeout: 20_000 })
      await window.getByTitle('Play Mix One').click()
      await window.waitForFunction(
        () => {
          const audio = document.getElementById('obsidian-audio') as HTMLAudioElement | null
          return !!audio && !audio.paused && audio.currentTime > 0.1
        },
        undefined,
        { timeout: 20_000 }
      )

      // During the AutoMix fade both decks are audible and follow the equal-power curve:
      // outgoing^2 + incoming^2 ≈ 1 (volumes are fractions of the 1.0 master volume).
      const sample = await window.waitForFunction(
        () => {
          const active = document.getElementById('obsidian-audio') as HTMLAudioElement | null
          const standby = document.getElementById('obsidian-audio-standby') as HTMLAudioElement | null
          if (!active || !standby) return null
          if (standby.paused || standby.currentTime <= 0.05) return null
          if (active.volume > 0.25 && active.volume < 0.85 && standby.volume > 0.25 && standby.volume < 0.85) {
            return { active: active.volume, standby: standby.volume, sumSquares: active.volume * active.volume + standby.volume * standby.volume }
          }
          return null
        },
        undefined,
        { timeout: 25_000, polling: 20 }
      )
      const values = (await sample.jsonValue()) as { active: number; standby: number; sumSquares: number }
      console.log('AUTOMIX SAMPLE', JSON.stringify(values))
      expect(values.sumSquares).toBeGreaterThan(0.9)
      expect(values.sumSquares).toBeLessThan(1.1)

      // Transition completes and the next track is current & playing
      await window.waitForFunction(
        () => {
          const s = window.__obsidianStores.player.getState()
          return s.currentTrack?.title === 'Mix Two' && s.isPlaying && s.index === 1
        },
        undefined,
        { timeout: 15_000 }
      )
      const after = (await window.evaluate(() => {
        const s = window.__obsidianStores.player.getState()
        const audio = document.getElementById('obsidian-audio') as HTMLAudioElement | null
        return { current: s.currentTrack?.title, isPlaying: s.isPlaying, rate: audio?.playbackRate ?? 1 }
      })) as { current: string; isPlaying: boolean; rate: number }
      expect(after.current).toBe('Mix Two')
      expect(after.isPlaying).toBe(true)
      expect(after.rate).toBe(1)

      expect(errors, errors.join('\n')).toEqual([])
    } finally {
      await electronApp.close()
    }
  })
})
