import { test, expect, _electron as electron } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const projectRoot = path.resolve(__dirname, '../..')
const ffmpegStatic = path.join(projectRoot, 'node_modules', 'ffmpeg-static', 'ffmpeg.exe')

function makeLongFixture(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-dspextra-files-'))
  const mp3 = path.join(dir, 'Long Tone.mp3')
  const res = spawnSync(
    fs.existsSync(ffmpegStatic) ? ffmpegStatic : 'ffmpeg',
    ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=90', '-c:a', 'libmp3lame', '-b:a', '128k',
      '-metadata', 'title=Long Tone', '-metadata', 'artist=Obsidian Test', mp3],
    { encoding: 'utf8' }
  )
  if (res.status !== 0) throw new Error('ffmpeg failed: ' + res.stderr)
  return dir
}

interface DspConfigSnapshot {
  sbc: { enabled: boolean; headroomTrimDb: number }
  pcmMode: string
  bitPerfect: boolean
}

test.describe('DSP extras: SBC conditioning and output precision', () => {
  test('SBC conditioning applies its 15-band curve, crest compressor and headroom trim; output precision persists; bit-perfect neutralizes it', async () => {
    const folder = makeLongFixture()
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-dspextra-'))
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
      await window.evaluate(async (folderPath) => {
        await window.obsidian.invoke('library:addFolder', { folderPath })
        await window.obsidian.invoke('library:scan', { force: true })
      }, folder)
      await window.reload()
      await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })

      await window.getByRole('navigation').getByRole('button', { name: 'Library', exact: true }).click()
      await window.getByTitle('Play Long Tone').first().click()
      await window.waitForFunction(
        () => {
          const audio = document.getElementById('obsidian-audio') as HTMLAudioElement | null
          const h = (window as unknown as { __obsidianAudio?: { getDspRms: () => number | null } }).__obsidianAudio
          const rms = h?.getDspRms()
          return !!audio && !audio.paused && audio.currentTime > 0.2 && typeof rms === 'number' && rms > 0.001
        },
        undefined,
        { timeout: 20_000 }
      )

      // Equalizer page: disable bit-perfect (default on) so effects can be applied
      await window.getByRole('navigation').getByRole('button', { name: 'Equalizer', exact: true }).click()
      await window.getByRole('button', { name: 'Disable Bit-Perfect mode' }).click()
      await expect.poll(async () => (await window.evaluate(() => window.__obsidianStores.app.getState().settings?.bit_perfect_mode))).toBe(false)

      // SBC conditioning toggle
      await window.getByRole('switch', { name: 'Bluetooth SBC Conditioning' }).click()
      await expect.poll(async () => (await window.evaluate(() => window.__obsidianAudio.getCurrentDspConfig() as DspConfigSnapshot)).sbc.enabled).toBe(true)
      const topology = (await window.evaluate(() => {
        const g = window.__obsidianAudio.getDspGraph()
        return { peqBands: g?.peqBands?.length ?? 0, sbcBands: g?.sbcBands?.length ?? 0, sbcActive: g?.sbcActive ?? null, sbcBandCount: g?.sbcBands?.length ?? 0 }
      })) as { peqBands: number; sbcBands: number; sbcActive: boolean | null; sbcBandCount: number }
      console.log('DSP TOPOLOGY', JSON.stringify(topology))
      expect(topology.sbcBands).toBe(15)
      expect(topology.sbcActive).toBe(true)
      expect(topology.peqBands).toBe(16)

      // The SBC conditioning curve is applied (16 kHz band = -6.5 dB) and headroom trim -1 dB (gain ≈ 0.891)
      await expect
        .poll(async () => await window.evaluate(() => Math.round((window.__obsidianAudio.getDspGraph()?.sbcBands[14].gain.value ?? 0) * 10) / 10), { timeout: 5000 })
        .toBe(-6.5)
      await expect
        .poll(async () => await window.evaluate(() => Math.round((window.__obsidianAudio.getDspGraph()?.sbcBands[10].gain.value ?? 0) * 10) / 10), { timeout: 5000 })
        .toBe(-0.4)
      await expect
        .poll(async () => await window.evaluate(() => Math.round((window.__obsidianAudio.getDspGraph()?.mixBus.gain.value ?? 0) * 100) / 100), { timeout: 5000 })
        .toBe(0.89)

      // Audio still flows through the graph with SBC enabled
      await expect
        .poll(async () => await window.evaluate(() => { const r = window.__obsidianAudio.getDspRms(); return typeof r === 'number' && r > 0.0005 }), { timeout: 5000 })
        .toBe(true)

      // Output precision select persists and reaches the DSP config
      await window.getByLabel('Output precision').selectOption('FLOAT_32')
      await expect.poll(async () => (await window.evaluate(() => window.__obsidianAudio.getCurrentDspConfig() as DspConfigSnapshot)).pcmMode).toBe('FLOAT_32')
      expect(await window.evaluate(() => window.__obsidianStores.app.getState().settings?.output_pcm_mode)).toBe('FLOAT_32')

      // Audio pipeline modal shows the output precision and SBC state
      await window.locator('footer').getByRole('button', { name: 'Open full player' }).click()
      await expect(window.getByText('Now Playing')).toBeVisible()
      await window.getByTitle('Audio pipeline details').click()
      const pipelineModal = window.getByRole('dialog')
      await expect(pipelineModal).toBeVisible()
      await expect(pipelineModal.getByText('Output precision')).toBeVisible()
      await expect(pipelineModal.getByText('32-bit float', { exact: true })).toBeVisible()
      await expect(pipelineModal.getByText('SBC conditioning')).toBeVisible()
      await expect(pipelineModal.getByText('On', { exact: true })).toBeVisible()
      await pipelineModal.getByRole('button', { name: 'Close' }).click()
      await window.getByRole('button', { name: 'Close player' }).click()

      // Bit-perfect neutralizes SBC (bands back to 0, headroom back to 1), PCM mode is unaffected
      await window.evaluate(() => window.__obsidianStores.app.getState().setSetting('bit_perfect_mode', true))
      await expect
        .poll(async () => await window.evaluate(() => {
          const g = window.__obsidianAudio.getDspGraph()
          const c = window.__obsidianAudio.getCurrentDspConfig() as DspConfigSnapshot
          return { sbc: c.sbc.enabled, band14: g?.sbcBands[14].gain.value ?? 0, mix: Math.round((g?.mixBus.gain.value ?? 0) * 100) / 100 }
        }), { timeout: 5000 })
        .toEqual({ sbc: false, band14: 0, mix: 1 })
      expect(await window.evaluate(() => window.__obsidianStores.app.getState().settings?.output_pcm_mode)).toBe('FLOAT_32')

      // Audio still playing
      expect(await window.evaluate(() => window.__obsidianStores.player.getState().isPlaying)).toBe(true)

      expect(errors, errors.join('\n')).toEqual([])
    } finally {
      await electronApp.close()
    }
  })
})
