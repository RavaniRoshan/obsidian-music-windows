import { test, expect, _electron as electron } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const projectRoot = path.resolve(__dirname, '../..')
const fixtures = path.join(projectRoot, 'tests', 'fixtures', 'audio')

test.describe('DSP graph, Equalizer and theme', () => {
  test('audio flows through the Web Audio graph and EQ / presets / 8D / reverb / bit-perfect apply live', async () => {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-eq-'))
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

      // Play a local track
      await window.getByRole('navigation').getByRole('button', { name: 'Library', exact: true }).click()
      await window.getByTitle('Play Test Tone One').first().click()
      await window.waitForFunction(
        () => {
          const audio = document.getElementById('obsidian-audio') as HTMLAudioElement | null
          return !!audio && !audio.paused && audio.currentTime > 0.2
        },
        undefined,
        { timeout: 20_000 }
      )

      // 1) The Web Audio graph is attached to both audio elements and produces non-zero RMS
      await window.waitForFunction(
        () => {
          const handle = (window as unknown as { __obsidianAudio?: { getDspRms: () => number | null; getDspGraph: () => { bands: unknown[]; sources: Map<unknown, unknown> } | null } }).__obsidianAudio
          if (!handle) return false
          const g = handle.getDspGraph()
          const rms = handle.getDspRms()
          return !!g && g.bands.length === 15 && g.sources.size === 2 && typeof rms === 'number' && rms > 0.001
        },
        undefined,
        { timeout: 15_000 }
      )
      const graphInfo = (await window.evaluate(() => {
        const handle = (window as unknown as { __obsidianAudio: { getDspGraph: () => { bands: unknown[]; sources: Map<unknown, unknown>; context: AudioContext } | null; getDspRms: () => number | null } }).__obsidianAudio
        const g = handle.getDspGraph()!
        return { bands: g.bands.length, sources: g.sources.size, contextState: g.context.state, rms: handle.getDspRms() }
      })) as { bands: number; sources: number; contextState: string; rms: number }
      console.log('DSP GRAPH', JSON.stringify(graphInfo))
      expect(graphInfo.bands).toBe(15)
      expect(graphInfo.sources).toBe(2)
      expect(graphInfo.rms).toBeGreaterThan(0.001)

      // 2) Open the Equalizer page: bit-perfect is on by default
      await window.getByRole('navigation').getByRole('button', { name: 'Equalizer', exact: true }).click()
      await expect(window.getByRole('button', { name: 'Disable Bit-Perfect mode' })).toBeVisible({ timeout: 10_000 })
      await window.getByRole('button', { name: 'Disable Bit-Perfect mode' }).click()
      await expect.poll(async () => (await window.evaluate(() => window.__obsidianStores.app.getState().settings?.bit_perfect_mode))).toBe(false)

      // 3) Set a band to +6 dB and enable the equalizer master switch
      const band25 = window.getByLabel('Band 25 Hz')
      await band25.fill('6')
      await expect.poll(async () => (await window.evaluate(() => window.__obsidianStores.app.getState().settings?.band_gains[0]))).toBe(6)
      await window.getByRole('switch', { name: 'Equalizer' }).click()
      await expect.poll(async () => (await window.evaluate(() => window.__obsidianStores.app.getState().settings?.master_enabled))).toBe(true)

      // The live AudioParam of the 25 Hz band filter reaches ~6 dB
      await expect
        .poll(
          async () =>
            await window.evaluate(() => {
              const h = window.__obsidianAudio
              const c = h.getCurrentDspConfig()
              const g = h.getDspGraph()
              return { eq: c?.eqEnabled, gain0: Math.round((g?.bands[0].gain.value ?? 0) * 10) / 10 }
            }),
          { timeout: 5000 }
        )
        .toEqual({ eq: true, gain0: 6 })

      // 4) Selecting a preset applies its gains
      await window.getByRole('button', { name: 'Bass Boost', exact: true }).click()
      await expect.poll(async () => (await window.evaluate(() => window.__obsidianStores.app.getState().settings?.selected_preset))).toBe('Bass Boost')
      const presetGains = (await window.evaluate(() => window.__obsidianStores.app.getState().settings?.band_gains)) as number[]
      expect(presetGains).toEqual([5.5, 5.0, 4.0, 3.0, 1.5, 0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0])

      // 5) 8D Audio drives the LFO gain to the configured depth
      await window.getByRole('switch', { name: '8D Audio' }).click()
      await expect.poll(async () => await window.evaluate(() => window.__obsidianAudio.getCurrentDspConfig()?.panning8d.enabled)).toBe(true)
      await expect
        .poll(async () => await window.evaluate(() => Math.round((window.__obsidianAudio.getDspGraph()?.lfoGain.gain.value ?? 0) * 100) / 100))
        .toBe(0.88)
      expect(await window.evaluate(() => Math.round((window.__obsidianAudio.getDspGraph()?.lfo.frequency.value ?? 0) * 1000) / 1000)).toBe(0.125)

      // 6) Reverb preset Hall applies its room size
      await window.getByRole('switch', { name: 'Reverb' }).click()
      await expect.poll(async () => await window.evaluate(() => window.__obsidianAudio.getCurrentDspConfig()?.reverb.enabled)).toBe(true)
      await window.getByRole('button', { name: 'Hall', exact: true }).click()
      await expect.poll(async () => await window.evaluate(() => window.__obsidianAudio.getCurrentDspConfig()?.reverb.preset)).toBe('HALL')
      await expect.poll(async () => await window.evaluate(() => window.__obsidianAudio.getCurrentDspConfig()?.reverb.roomSize)).toBe(0.78)

      // 6b) Surround+, Crossfeed, Tube Warmth, HDR Dynamics and Loudness contour apply live
      await window.getByRole('button', { name: 'Front Stage', exact: true }).click()
      await expect.poll(async () => await window.evaluate(() => window.__obsidianAudio.getCurrentDspConfig()?.surround.width)).toBe(1.5)
      await expect
        .poll(async () => await window.evaluate(() => Math.round((window.__obsidianAudio.getDspGraph()?.sLL.gain.value ?? 0) * 100) / 100))
        .toBe(1.25)

      await window.getByRole('switch', { name: 'Crossfeed' }).click()
      await expect.poll(async () => await window.evaluate(() => window.__obsidianAudio.getCurrentDspConfig()?.crossfeedEnabled)).toBe(true)
      await expect
        .poll(async () => await window.evaluate(() => Math.round((window.__obsidianAudio.getDspGraph()?.cfLRGain.gain.value ?? 0) * 100) / 100))
        .toBe(0.25)

      await window.getByRole('switch', { name: 'Tube Warmth' }).click()
      await expect.poll(async () => await window.evaluate(() => window.__obsidianAudio.getCurrentDspConfig()?.tubeWarmth.enabled)).toBe(true)

      await window.getByRole('switch', { name: 'HDR Dynamics' }).click()
      await expect.poll(async () => await window.evaluate(() => window.__obsidianAudio.getCurrentDspConfig()?.hdrDynamics.enabled)).toBe(true)

      await window.getByRole('switch', { name: 'Loudness contour' }).click()
      await expect.poll(async () => await window.evaluate(() => window.__obsidianAudio.getCurrentDspConfig()?.loudness.enabled)).toBe(true)
      await expect
        .poll(async () => await window.evaluate(() => Math.round((window.__obsidianAudio.getDspGraph()?.loudnessLow.gain.value ?? 0) * 100) / 100))
        .toBeGreaterThan(1)

      // 7) Audio is still playing and passing through the graph after all the changes
      const playingState = (await window.evaluate(() => {
        const s = window.__obsidianStores.player.getState()
        return { isPlaying: s.isPlaying, positionMs: s.positionMs }
      })) as { isPlaying: boolean; positionMs: number }
      expect(playingState.isPlaying).toBe(true)
      const rmsAfter = (await window.evaluate(() => window.__obsidianAudio.getDspRms())) as number
      expect(rmsAfter).toBeGreaterThan(0.0005)

      // 8) Re-enabling bit-perfect neutralizes the EQ and effects
      await window.evaluate(() => window.__obsidianStores.app.getState().setSetting('bit_perfect_mode', true))
      await expect
        .poll(
          async () =>
            await window.evaluate(() => {
              const h = window.__obsidianAudio
              const c = h.getCurrentDspConfig()
              const g = h.getDspGraph()
              return { eq: c?.eqEnabled, gain0: g?.bands[0].gain.value ?? 0, lfo: g?.lfoGain.gain.value ?? 0 }
            }),
          { timeout: 5000 }
        )
        .toEqual({ eq: false, gain0: 0, lfo: 0 })
      const neutral = (await window.evaluate(() => {
        const h = window.__obsidianAudio
        const c = h.getCurrentDspConfig()
        const g = h.getDspGraph()!
        return {
          surround: c?.surround.width,
          sLL: Math.round(g.sLL.gain.value * 100) / 100,
          cf: Math.round(g.cfLRGain.gain.value * 100) / 100,
          loudLow: Math.round(g.loudnessLow.gain.value * 100) / 100,
          tube: c?.tubeWarmth.enabled,
          hdr: c?.hdrDynamics.enabled
        }
      })) as { surround: number; sLL: number; cf: number; loudLow: number; tube: boolean; hdr: boolean }
      expect(neutral).toEqual({ surround: 1, sLL: 1, cf: 0, loudLow: 0, tube: false, hdr: false })

      // 9) Audio pipeline details modal from the full player
      await window.locator('footer').getByRole('button', { name: 'Open full player' }).click()
      await expect(window.getByText('Now Playing')).toBeVisible()
      await window.getByTitle('Audio pipeline details').click()
      await expect(window.getByText('Audio pipeline', { exact: true })).toBeVisible()
      await expect(window.getByText('Codec', { exact: true })).toBeVisible()
      await expect(window.getByText('Local file (local)', { exact: true })).toBeVisible()
      await window.getByRole('button', { name: 'Close' }).last().click()
      await window.getByRole('button', { name: 'Close player' }).click()
      await expect(window.getByText('Now Playing')).not.toBeVisible()

      // 10) Theme switching on the Profile page
      await window.getByRole('navigation').getByRole('button', { name: 'Profile & Settings', exact: true }).click()
      await window.getByRole('button', { name: 'Light', exact: true }).click()
      await expect.poll(async () => await window.evaluate(() => document.documentElement.dataset.theme)).toBe('light')
      await window.getByRole('button', { name: 'Dark', exact: true }).click()
      await expect.poll(async () => await window.evaluate(() => document.documentElement.dataset.theme)).toBe('dark')

      expect(errors, errors.join('\n')).toEqual([])
    } finally {
      await electronApp.close()
    }
  })
})
