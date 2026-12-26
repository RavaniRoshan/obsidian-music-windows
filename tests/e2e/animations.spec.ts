import { test, expect, _electron as electron } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const projectRoot = path.resolve(__dirname, '../..')
const ffmpegStatic = path.join(projectRoot, 'node_modules', 'ffmpeg-static', 'ffmpeg.exe')

function makeLongFixture(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-anim-files-'))
  const mp3 = path.join(dir, 'Long Tone.mp3')
  const cover = path.join(dir, 'cover.png')
  const ff = fs.existsSync(ffmpegStatic) ? ffmpegStatic : 'ffmpeg'
  const coverRes = spawnSync(ff, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=#7a30ff:s=256x256:d=1', '-frames:v', '1', cover], { encoding: 'utf8' })
  if (coverRes.status !== 0) throw new Error('ffmpeg cover failed: ' + coverRes.stderr)
  const res = spawnSync(
    ff,
    ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=90', '-i', cover,
      '-map', '0:a', '-map', '1:v', '-c:a', 'libmp3lame', '-b:a', '128k', '-c:v', 'png', '-disposition:v', 'attached_pic',
      '-metadata', 'title=Long Tone', '-metadata', 'artist=Obsidian Test', mp3],
    { encoding: 'utf8' }
  )
  if (res.status !== 0) throw new Error('ffmpeg failed: ' + res.stderr)
  fs.rmSync(cover, { force: true })
  return dir
}

test.describe('UI/UX animations and primitives', () => {
  test('page transitions, equalizer bars, artwork fade, Radix modal, dropdown, tooltip, toast and reduced effects work', async () => {
    const folder = makeLongFixture()
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-anim-'))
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

      // 1) Page transition: sample the new page element as soon as it is inserted in <main>
      await window.evaluate(() => {
        const state = { samples: [] as { opacity: number; animations: number }[] }
        ;(window as unknown as { __ptState: typeof state }).__ptState = state
        const main = document.querySelector('main')!
        const observer = new MutationObserver(() => {
          const child = main.firstElementChild as HTMLElement | null
          if (child && !child.dataset.sampled) {
            child.dataset.sampled = '1'
            state.samples.push({ opacity: parseFloat(getComputedStyle(child).opacity), animations: child.getAnimations().length })
          }
        })
        observer.observe(main, { childList: true })
        ;(window as unknown as { __ptObserver: MutationObserver }).__ptObserver = observer
      })
      await window.getByRole('navigation').getByRole('button', { name: 'Library', exact: true }).click()
      await expect(window.getByRole('heading', { name: /Local tracks/ })).toBeVisible({ timeout: 20_000 })
      const transition = (await window.evaluate(() => {
        const state = (window as unknown as { __ptState: { samples: { opacity: number; animations: number }[] } }).__ptState
        ;(window as unknown as { __ptObserver: MutationObserver }).__ptObserver.disconnect()
        return { samples: state.samples }
      })) as { samples: { opacity: number; animations: number }[] }
      console.log('PAGE TRANSITION', JSON.stringify(transition))
      expect(transition.samples.length).toBeGreaterThan(0)
      expect(transition.samples[0].opacity).toBeLessThan(1) // starts transparent and animates in
      // After the transition completes the page is fully visible
      await expect
        .poll(async () => await window.evaluate(() => getComputedStyle(document.querySelector('main > div') as HTMLElement).opacity), { timeout: 3000 })
        .toBe('1')

      // 2) Play a local track: equalizer bars + artwork fade-in
      await window.getByTitle('Play Long Tone').first().click()
      await window.waitForFunction(
        () => {
          const audio = document.getElementById('obsidian-audio') as HTMLAudioElement | null
          return !!audio && !audio.paused && audio.currentTime > 0.2
        },
        undefined,
        { timeout: 20_000 }
      )
      await expect(window.getByTestId('now-playing-bar')).toBeVisible()
      await expect
        .poll(
          async () =>
            await window.evaluate(() => {
              const footer = document.querySelector('[data-testid="now-playing-bar"]')
              if (!footer) return []
              const bars = Array.from(footer.querySelectorAll('span[aria-hidden] > span')).slice(0, 3)
              return bars.map((b) => getComputedStyle(b).animationName)
            }),
          { timeout: 5000 }
        )
        .toEqual(['eq-bar', 'eq-bar', 'eq-bar'])
      const artworkInfo = (await window.evaluate(() => {
        const imgs = Array.from(document.querySelectorAll('img.artwork-img')) as HTMLImageElement[]
        return { count: imgs.length, first: imgs[0] ? { anim: getComputedStyle(imgs[0]).animationName, src: imgs[0].src.slice(0, 60), complete: imgs[0].complete, naturalWidth: imgs[0].naturalWidth } : null }
      })) as { count: number; first: { anim: string; src: string; complete: boolean; naturalWidth: number } | null }
      console.log('ARTWORK INFO', JSON.stringify(artworkInfo))
      expect(artworkInfo.count).toBeGreaterThan(0)
      expect(artworkInfo.first?.anim).toBe('fade-in')

      // 3) Radix Dialog (modal): Import YouTube dialog opens with slide-up animation and closes with Escape
      await window.getByRole('button', { name: 'Import YouTube' }).click()
      const dialog = window.getByRole('dialog')
      await expect(dialog).toBeVisible({ timeout: 10_000 })
      await expect(dialog).toHaveAttribute('data-state', 'open')
      const dialogAnim = await dialog.evaluate((el) => getComputedStyle(el).animationName)
      expect(dialogAnim).toBe('slide-up')
      const overlayAnim = await window.evaluate(() => {
        const overlay = document.querySelector('[data-radix-dialog-overlay]') as HTMLElement | null
        if (overlay) return getComputedStyle(overlay).animationName
        // fallback: find an element with role presentation / fixed overlay
        const candidates = Array.from(document.querySelectorAll('div.fixed.inset-0')) as HTMLElement[]
        return candidates.length > 0 ? getComputedStyle(candidates[0]).animationName : null
      })
      console.log('DIALOG OVERLAY ANIM', overlayAnim)
      await window.keyboard.press('Escape')
      await expect(dialog).not.toBeVisible({ timeout: 5000 })

      // 4) Radix DropdownMenu (track "⋯" menu) opens and closes
      const moreButton = window.getByRole('button', { name: 'More actions for Long Tone' }).first()
      await window.getByTitle('Play Long Tone').first().hover()
      await moreButton.click()
      const menu = window.getByRole('menu')
      await expect(menu).toBeVisible({ timeout: 5000 })
      await expect(menu).toHaveAttribute('data-state', 'open')
      await expect(menu.getByRole('menuitem', { name: 'Play next' })).toBeVisible()
      await expect(menu.getByRole('menuitem', { name: 'Add to queue' })).toBeVisible()
      await window.keyboard.press('Escape')
      await expect(menu).not.toBeVisible({ timeout: 5000 })

      // 5) Radix Tooltip on an icon button
      const expandButton = window.locator('footer').getByRole('button', { name: 'Open full player' })
      await expandButton.hover()
      const tooltip = window.getByRole('tooltip')
      await expect(tooltip).toBeVisible({ timeout: 5000 })
      await expect(tooltip).toContainText('Open full player')
      await window.mouse.move(5, 5)

      // 6) Toast appears with the slide-up animation and auto-dismisses
      await window.evaluate(() => window.__obsidianStores.app.getState().pushToast('Animation toast test', 'info'))
      const toast = window.getByText('Animation toast test')
      await expect(toast).toBeVisible({ timeout: 5000 })
      const toastAnim = await toast.evaluate((el) => {
        const wrapper = el.closest('.glass') ?? el
        return getComputedStyle(wrapper).animationName
      })
      expect(toastAnim).toBe('slide-up')
      await expect(toast).not.toBeVisible({ timeout: 8000 })

      // 7) Full player overlay animation
      await expandButton.click()
      await expect(window.getByText('Now Playing')).toBeVisible()
      const fullPlayerAnim = await window.evaluate(() => {
        const overlay = document.querySelector('.fixed.inset-x-0.bottom-0.top-\\[38px\\]') as HTMLElement | null
        return overlay ? getComputedStyle(overlay).animationName : null
      })
      console.log('FULL PLAYER ANIM', fullPlayerAnim)
      await window.getByRole('button', { name: 'Close player' }).click()
      await expect(window.getByText('Now Playing')).not.toBeVisible()

      // 8) Reduced effects flag is applied to <html>
      await window.evaluate(() => window.__obsidianStores.app.getState().setSetting('reduced_effects', true))
      await expect.poll(async () => await window.evaluate(() => document.documentElement.dataset.reducedEffects)).toBe('true')
      await window.evaluate(() => window.__obsidianStores.app.getState().setSetting('reduced_effects', false))
      await expect.poll(async () => await window.evaluate(() => document.documentElement.dataset.reducedEffects)).toBe('false')

      expect(errors, errors.join('\n')).toEqual([])
    } finally {
      await electronApp.close()
    }
  })
})
