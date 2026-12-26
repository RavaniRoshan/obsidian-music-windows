import { test, expect, _electron as electron } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const projectRoot = path.resolve(__dirname, '../..')

export function freshUserData(prefix = 'obsidian-e2e-'): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

test.describe('Obsidian Music for Windows', () => {
  test('boots into the shell with sidebar, home page and now-playing bar', async () => {
    const userData = freshUserData()
    const electronApp = await electron.launch({
      args: ['.'],
      cwd: projectRoot,
      env: { ...process.env, OBSIDIAN_USER_DATA: userData, NODE_ENV: 'production' }
    })
    const errors: string[] = []
    const window = await electronApp.firstWindow()
    window.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`))
    window.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`)
    })

    await window.waitForLoadState('domcontentloaded')
    await expect(window.getByText('Obsidian Music', { exact: true })).toBeVisible({ timeout: 20_000 })
    await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })
    await expect(window.getByText('Nothing playing')).toBeVisible({ timeout: 20_000 })

    // Sidebar navigation works
    await window.getByRole('button', { name: 'Library', exact: true }).click()
    await expect(window.getByPlaceholder('New playlist')).toBeVisible({ timeout: 10_000 })
    await expect(window.getByText('Collections')).toBeVisible()

    // Electron main process is healthy: app info IPC works
    const info = await window.evaluate(() => window.obsidian.invoke('app:info', undefined))
    expect((info as { streamProxyPort: number }).streamProxyPort).toBeGreaterThan(0)

    expect(errors, errors.join('\n')).toEqual([])
    await electronApp.close()
  })
})
