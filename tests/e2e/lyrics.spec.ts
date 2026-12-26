import { test, expect, _electron as electron } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const projectRoot = path.resolve(__dirname, '../..')
const ffmpegStatic = path.join(projectRoot, 'node_modules', 'ffmpeg-static', 'ffmpeg.exe')

function makeFixtureFolder(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-lyrics-'))
  const mp3 = path.join(dir, 'Lyrics Fixture.mp3')
  const ffmpeg = fs.existsSync(ffmpegStatic) ? ffmpegStatic : 'ffmpeg'
  const res = spawnSync(
    ffmpeg,
    ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=16', '-c:a', 'libmp3lame', '-b:a', '128k',
      '-metadata', 'title=Lyrics Fixture', '-metadata', 'artist=Obsidian Test', '-metadata', 'album=Fixtures', mp3],
    { encoding: 'utf8' }
  )
  if (res.status !== 0) throw new Error('ffmpeg failed: ' + res.stderr)
  fs.writeFileSync(
    path.join(dir, 'Lyrics Fixture.lrc'),
    ['[00:01.00]First line of the song', '[00:04.00]Second line of the song', '[00:08.00]Third line of the song', '[00:12.00]Fourth line of the song'].join('\n'),
    'utf8'
  )
  return dir
}

test.describe('Synced lyrics panel', () => {
  test('shows sidecar LRC lyrics and highlights the active line while playing', async () => {
    const folder = makeFixtureFolder()
    const electronApp = await electron.launch({
      args: ['.'],
      cwd: projectRoot,
      env: { ...process.env, OBSIDIAN_USER_DATA: fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-lyrics-ud-')), NODE_ENV: 'production' }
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
      await window.evaluate(async (folderPath) => {
        await window.obsidian.invoke('library:addFolder', { folderPath })
        await window.obsidian.invoke('library:scan', { force: true })
      }, folder)
      await window.reload()
      await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })

      await window.getByRole('navigation').getByRole('button', { name: 'Library', exact: true }).click()
      await expect(window.getByText('Lyrics Fixture')).toBeVisible({ timeout: 20_000 })
      await window.getByTitle('Play Lyrics Fixture').first().click()
      await window.waitForFunction(
        () => {
          const audio = document.getElementById('obsidian-audio') as HTMLAudioElement | null
          return !!audio && !audio.paused && audio.currentTime > 0.05
        },
        undefined,
        { timeout: 20_000 }
      )

      // Open full player and the Lyrics tab
      await window.locator('footer').getByRole('button', { name: 'Open full player' }).click()
      await expect(window.getByText('Now Playing')).toBeVisible()
      await window.getByRole('button', { name: 'Lyrics', exact: true }).last().click()

      // Provider pill shows the local sidecar source
      await expect(window.getByRole('button', { name: /Local \.lrc file/ })).toBeVisible({ timeout: 15_000 })
      await expect(window.getByText('First line of the song')).toBeVisible()
      await expect(window.getByText('Fourth line of the song')).toBeVisible()

      // Active line advances as playback progresses
      const activeText = () => window.evaluate(() => document.querySelector('[data-active="true"]')?.textContent ?? '')
      await window.waitForFunction(() => (document.querySelector('[data-active="true"]')?.textContent ?? '').includes('Second line'), undefined, { timeout: 12_000 })
      expect(await activeText()).toContain('Second line')
      await window.waitForFunction(() => (document.querySelector('[data-active="true"]')?.textContent ?? '').includes('Third line'), undefined, { timeout: 12_000 })
      expect(await activeText()).toContain('Third line')

      expect(errors, errors.join('\n')).toEqual([])
    } finally {
      await electronApp.close()
    }
  })
})
