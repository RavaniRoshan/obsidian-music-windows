#!/usr/bin/env node
/**
 * Captures real screenshots of the running app into website/assets/screenshots/*.png.
 * Creates a temporary local library with embedded cover art and a sidecar LRC.
 * Exports WebP previews alongside the full-size PNGs.
 * Pass --local-only to skip screenshots that require the YouTube Music catalog.
 *
 * Usage: node scripts/capture-screenshots.mjs
 */
import { _electron as electron } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const root = process.cwd()
const ffmpeg = path.join(root, 'node_modules', 'ffmpeg-static', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg')
const localOnly = process.argv.includes('--local-only')
const outDir = path.join(root, 'website', 'assets', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, { encoding: 'utf8', ...opts })
  if (res.status !== 0) throw new Error(`${cmd} failed: ${res.stderr}`)
  return res.stdout
}

// ── Temporary library ─────────────────────────────────────────────────────
const musicDir = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-shots-'))
const cover = path.join(root, 'website', 'assets', 'marketing', 'obsidian-nights.jpg')

function makeTrack(fileName, title, artist, album, codecArgs) {
  const out = path.join(musicDir, fileName)
  run(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo:d=150',
    '-i', cover,
    '-map', '0:a', '-map', '1:v', ...codecArgs, '-c:v', 'png', '-disposition:v', 'attached_pic',
    '-metadata', `title=${title}`, '-metadata', `artist=${artist}`, '-metadata', `album=${album}`,
    out
  ])
}
makeTrack('Obsidian Nights.mp3', 'Obsidian Nights', 'The Obsidian Band', 'Midnight Sessions', ['-c:a', 'libmp3lame', '-b:a', '192k'])
makeTrack('Molten Glass.mp3', 'Molten Glass', 'Aria Vale', 'Afterglow', ['-c:a', 'libmp3lame', '-b:a', '192k'])
makeTrack('Glass Rain.flac', 'Glass Rain', 'Nova Lane', 'Afterglow', ['-c:a', 'flac'])

fs.writeFileSync(
  path.join(musicDir, 'Obsidian Nights.lrc'),
  [
    '[00:00.60]City lights are bleeding through the glass',
    '[00:04.20]Every shadow moves a little slow',
    '[00:08.00]I hear the bassline calling out my name',
    '[00:11.80]We are the midnight, we are the flame',
    '[00:16.00]Hold the moment, let it burn',
    '[00:20.00]Some things never learn'
  ].join('\n'),
  'utf8'
)

const coverDataUrl = 'data:image/jpeg;base64,' + fs.readFileSync(cover).toString('base64')

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-shots-ud-'))
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({
  download_directory: path.join(userData, 'downloads'),
  window_bounds: { width: 1603, height: 1028 },
  bootstrap_version: 2,
  close_to_tray: false
}))
const app = await electron.launch({
  args: ['.', '--mute-audio', '--force-device-scale-factor=1'],
  cwd: root,
  env: { ...process.env, OBSIDIAN_USER_DATA: userData, NODE_ENV: 'production' }
})
const win = await app.firstWindow()
win.on('console', (m) => {
  if (m.type() === 'error') console.log('console.error:', m.text().slice(0, 200))
})
await win.waitForLoadState('domcontentloaded')
await win.getByText('What would you like to listen to?').waitFor({ timeout: 30000 })

await win.evaluate(
  async ({ folder, coverUrl }) => {
    await window.obsidian.invoke('library:addFolder', { folderPath: folder })
    await window.obsidian.invoke('library:scan', { force: true })
    await window.obsidian.invoke('settings:set', { key: 'onboarding_complete', value: true })
    const history = [
      ['local-obsidian-nights', 'Obsidian Nights', 'The Obsidian Band'],
      ['local-molten-glass', 'Molten Glass', 'Aria Vale'],
      ['local-glass-rain', 'Glass Rain', 'Nova Lane']
    ]
    for (const [videoId, title, uploader] of history) {
      await window.obsidian.invoke('history:record', { videoId, title, uploader, thumbnailUrl: coverUrl, source: 'home' })
    }
  },
  { folder: musicDir, coverUrl: coverDataUrl }
)
await win.reload()
await win.getByText('What would you like to listen to?').waitFor({ timeout: 30000 })

const shots = []
async function shot(name, note) {
  const file = path.join(outDir, `${name}.png`)
  await win.screenshot({ path: file })
  const webp = ['-c:v', 'libwebp', '-compression_level', '6']
  const ffmpegInput = ['-hide_banner', '-loglevel', 'error', '-y', '-i', file]
  run(ffmpeg, [...ffmpegInput, '-vf', 'scale=800:-1:flags=lanczos', ...webp, '-quality', '91', path.join(outDir, `${name}-800.webp`)])
  if (['player', 'discover', 'equalizer'].includes(name)) {
    run(ffmpeg, [...ffmpegInput, '-vf', 'scale=1603:-1:flags=lanczos', ...webp, '-quality', '93', path.join(outDir, `${name}-1603.webp`)])
  }
  const size = fs.statSync(file).size
  shots.push({ name, size })
  console.log(`captured ${name}.png (${size} bytes)${note ? ' — ' + note : ''}`)
}
const waitImages = async () => {
  await win.waitForTimeout(600)
}

if (!localOnly) {
  // 1) Home: wait for YouTube Music shelves
  await win.getByText('YouTube Music', { exact: true }).first().waitFor({ timeout: 30000 })
  await win.locator('main button[title^="Open "]').first().waitFor({ timeout: 45000 }).catch(() => undefined)
  await waitImages()
  await shot('home', 'Home page')

  // 2) Search
  await win.getByRole('navigation').getByRole('button', { name: 'Search', exact: true }).click()
  const input = win.getByPlaceholder('Search songs, artists, albums, playlists…')
  await input.waitFor({ timeout: 10000 })
  await input.fill('Hanumankind Big Dawgs')
  await input.press('Enter')
  await win.getByText('Top match').waitFor({ timeout: 45000 })
  await waitImages()
  await shot('search', 'Search results')
}

// 3) Library + play a track with sidecar lyrics
await win.getByRole('navigation').getByRole('button', { name: 'Library', exact: true }).click()
await win.getByTitle('Play Obsidian Nights').first().waitFor({ timeout: 20000 })
await win.getByTitle('Play Obsidian Nights').first().click()
await win.waitForFunction(
  () => {
    const audio = document.getElementById('obsidian-audio')
    return !!audio && !audio.paused && audio.currentTime > 0.2
  },
  undefined,
  { timeout: 20000 }
)
await waitImages()
await shot('library', 'Library page')

// 4) Full player with lyrics
await win.locator('footer').getByRole('button', { name: 'Open full player' }).click()
await win.getByText('Now Playing').waitFor({ timeout: 10000 })
await win.getByRole('button', { name: 'Lyrics', exact: true }).last().click()
await win.getByRole('button', { name: /Local \.lrc file/ }).waitFor({ timeout: 15000 })
await win.waitForFunction(
  () => {
    const active = document.querySelector('[data-active="true"]')
    return !!active && (active.textContent ?? '').length > 0
  },
  undefined,
  { timeout: 15000 }
)
// Focusing the Lyrics tab can scroll the player backdrop horizontally in Chromium.
await win.evaluate(() => {
  const player = document.querySelector('div.fixed.overflow-hidden:has(button[aria-label="Close player"])')
  if (player) player.scrollLeft = 0
})
await win.mouse.move(0, 0)
await win.waitForTimeout(5100)
await shot('player', 'Full player with synced lyrics')
await win.getByRole('button', { name: 'Close player' }).click()

if (!localOnly) {
  // 5) Discover list + reel
  await win.getByRole('navigation').getByRole('button', { name: 'Discover', exact: true }).click()
  await win.locator('main button[title^="Play "]').first().waitFor({ timeout: 45000 })
  await waitImages()
  await shot('discover', 'Discover list')
  await win.getByRole('button', { name: 'Reel', exact: true }).click()
  await win.getByText(/For you · 1\//).waitFor({ timeout: 15000 })
  await win.getByText(/Best part at \d+:\d\d/).first().waitFor({ timeout: 45000 }).catch(() => undefined)
  await win.waitForTimeout(800)
  await shot('reel', 'Discovery reel')
}

// 6) Equalizer
await win.getByRole('navigation').getByRole('button', { name: 'Equalizer', exact: true }).click()
await win.getByRole('heading', { name: 'Equalizer', exact: true }).waitFor({ timeout: 15000 }).catch(() => undefined)
const disableBitPerfect = win.getByRole('button', { name: 'Disable Bit-Perfect mode' })
if ((await disableBitPerfect.count()) > 0) {
  await disableBitPerfect.click()
  await win.waitForTimeout(400)
}
await win.getByRole('button', { name: 'Bass Boost', exact: true }).click().catch(() => undefined)
await win.waitForTimeout(500)
await shot('equalizer', 'Equalizer page')

// 7) Sources
await win.getByRole('navigation').getByRole('button', { name: 'Sources', exact: true }).click()
await win.getByText('YouTube Music', { exact: true }).first().waitFor({ timeout: 15000 })
await win.waitForTimeout(2500)
await shot('sources', 'Sources page')

// 8) Account dialog
await win.getByRole('button', { name: /Not signed in/ }).click()
await win.getByTestId('account-dialog-signed-out').waitFor({ timeout: 10000 })
await win.waitForTimeout(400)
await shot('account', 'Account dialog')
await win.keyboard.press('Escape')
await win.waitForTimeout(300)

// 9) Profile + storage manager
await win.getByRole('navigation').getByRole('button', { name: 'Profile & Settings', exact: true }).click()
await win.getByTestId('storage-manager').waitFor({ timeout: 15000 })
await win.getByTestId('storage-manager').scrollIntoViewIfNeeded()
await win.waitForTimeout(500)
await shot('profile', 'Data & storage manager')

await app.close()
fs.rmSync(musicDir, { recursive: true, force: true })
fs.rmSync(userData, { recursive: true, force: true })
console.log('All screenshots captured:', shots.length)
