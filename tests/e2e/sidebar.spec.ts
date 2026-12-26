import { test, expect, _electron as electron } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const projectRoot = path.resolve(__dirname, '../..')

test.describe('Collapsible sidebar', () => {
  test('collapses to an icon rail, keeps navigation and tooltips, and remembers the state across restarts', async () => {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-e2e-sidebar-'))
    let electronApp = await electron.launch({
      args: ['.'],
      cwd: projectRoot,
      env: { ...process.env, OBSIDIAN_USER_DATA: userData, NODE_ENV: 'production' }
    })
    let window = await electronApp.firstWindow()
    const errors: string[] = []
    window.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`))
    window.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`)
    })
    try {
      await window.waitForLoadState('domcontentloaded')
      await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })

      const sidebar = window.getByTestId('sidebar')
      await expect(sidebar).toHaveAttribute('data-collapsed', 'false')
      const widthOf = async (): Promise<number> => await window.evaluate(() => document.querySelector('[data-testid="sidebar"]')!.getBoundingClientRect().width)
      expect(Math.round(await widthOf())).toBe(228)
      // Nav labels visible when expanded
      await expect(window.getByRole('navigation').getByText('Library', { exact: true })).toBeVisible()
      await expect(window.getByText('Your library')).toBeVisible()

      // Collapse via the header button
      await window.getByRole('button', { name: 'Collapse sidebar' }).click()
      await expect(sidebar).toHaveAttribute('data-collapsed', 'true')
      await expect.poll(async () => Math.round(await widthOf()), { timeout: 3000 }).toBe(68)
      // Labels are hidden in the rail, but the buttons keep their accessible names
      await expect(window.getByRole('navigation').getByText('Library', { exact: true })).toHaveCount(0)
      await expect(window.getByText('Your library')).toHaveCount(0)
      const navNames = (await window.evaluate(() =>
        Array.from(document.querySelectorAll('nav[aria-label="Main navigation"] button')).map((b) => b.getAttribute('aria-label'))
      )) as string[]
      expect(navNames).toEqual(['Home', 'Search', 'Discover', 'Library', 'History', 'Equalizer', 'Sources', 'Profile & Settings'])

      // Navigating from the collapsed rail still works
      await window.getByRole('navigation').getByRole('button', { name: 'Library', exact: true }).click()
      await expect(window.getByRole('heading', { name: /Local tracks/ })).toBeVisible({ timeout: 10_000 })

      // Hovering a collapsed nav icon shows a tooltip
      await window.getByRole('navigation').getByRole('button', { name: 'Equalizer', exact: true }).hover()
      await expect(window.getByRole('tooltip')).toContainText('Equalizer', { timeout: 5000 })

      // State is persisted in settings
      expect(await window.evaluate(() => window.__obsidianStores.app.getState().settings?.sidebar_collapsed)).toBe(true)

      // Ctrl+B expands it again
      await window.mouse.move(400, 400)
      await window.keyboard.press('Control+b')
      await expect(sidebar).toHaveAttribute('data-collapsed', 'false')
      await expect.poll(async () => Math.round(await widthOf()), { timeout: 3000 }).toBe(228)
      await expect(window.getByRole('navigation').getByText('Library', { exact: true })).toBeVisible()

      // Collapse again and restart: the app restores the collapsed rail
      await window.getByRole('button', { name: 'Collapse sidebar' }).click()
      await expect.poll(async () => Math.round(await widthOf()), { timeout: 3000 }).toBe(68)
      expect(errors, errors.join('\n')).toEqual([])
      await electronApp.close()

      electronApp = await electron.launch({
        args: ['.'],
        cwd: projectRoot,
        env: { ...process.env, OBSIDIAN_USER_DATA: userData, NODE_ENV: 'production' }
      })
      window = await electronApp.firstWindow()
      await window.waitForLoadState('domcontentloaded')
      await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })
      await expect(window.getByTestId('sidebar')).toHaveAttribute('data-collapsed', 'true')
      const restoredWidth = await window.evaluate(() => document.querySelector('[data-testid="sidebar"]')!.getBoundingClientRect().width)
      expect(Math.round(restoredWidth)).toBe(68)

      // Expand for a clean final state
      await window.getByRole('button', { name: 'Expand sidebar' }).click()
      await expect(window.getByTestId('sidebar')).toHaveAttribute('data-collapsed', 'false')
      await expect.poll(async () => Math.round(await window.evaluate(() => document.querySelector('[data-testid="sidebar"]')!.getBoundingClientRect().width)), { timeout: 3000 }).toBe(228)
    } finally {
      await electronApp.close()
    }
  })
})
