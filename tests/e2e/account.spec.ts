import { test, expect, _electron as electron } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const projectRoot = path.resolve(__dirname, '../..')

function freshUserData(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

const SAVED_ACCOUNT = {
  cookie: 'VISITOR_INFO1_LIVE=abc; SAPISID=test-sapisid-value; __Secure-3PAPISID=test-3papisid; SID=test-sid',
  name: 'Test Listener',
  email: 'listener@example.com',
  avatarUrl: 'https://example.com/avatar.png',
  authUser: '0',
  pageId: null,
  visitorData: 'Cgt-test',
  needsRelogin: false,
  savedAt: Date.now()
}

test.describe('YouTube account UI', () => {
  test.skip(process.env.OBSIDIAN_SKIP_LIVE_E2E === '1', 'live network services are not reachable from CI')
  test('signed-out state, opening the embedded Google sign-in window, and cancelling', async () => {
    test.setTimeout(240_000)
    const userData = freshUserData('obsidian-e2e-account-')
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
      // Sidebar shows the signed-out chip
      await expect(window.getByText('Not signed in')).toBeVisible()
      await expect(window.getByText('Sign in to YouTube Music')).toBeVisible()

      // Clicking the sidebar chip opens the optional account dialog
      await window.getByRole('button', { name: /Not signed in/ }).click()
      const dialogSignedOut = window.getByTestId('account-dialog-signed-out')
      await expect(dialogSignedOut).toBeVisible({ timeout: 10_000 })
      await expect(dialogSignedOut.getByText('Sign in with Google')).toBeVisible()
      await expect(dialogSignedOut.getByText('Continue without an account')).toBeVisible()
      await expect(dialogSignedOut.getByText(/Signing in is/)).toBeVisible()
      // Continue without an account closes the dialog
      await dialogSignedOut.getByRole('button', { name: /Continue without an account/ }).click()
      await expect(dialogSignedOut).not.toBeVisible()

      // Profile page sign-in button also opens the dialog
      await window.getByRole('navigation').getByRole('button', { name: 'Profile & Settings', exact: true }).click()
      const signInButton = window.getByRole('button', { name: 'Sign in with YouTube' })
      await expect(signInButton).toBeVisible({ timeout: 10_000 })
      await signInButton.click()
      await expect(dialogSignedOut).toBeVisible({ timeout: 10_000 })

      // Click "Sign in with Google" → an embedded window opens Google's sign-in page
      await dialogSignedOut.getByRole('button', { name: /Sign in with Google/ }).click()
      const loginUrlFromMain = async (): Promise<string> => {
        return await Promise.race([
          electronApp.evaluate(({ BrowserWindow }) => {
            const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().startsWith('https://accounts.google.com'))
            return w ? w.webContents.getURL() : ''
          }),
          new Promise<string>((resolve) => setTimeout(() => resolve(''), 3000))
        ])
      }
      // The login window loads Google's sign-in page (its title becomes "YouTube", so match by URL)
      await expect.poll(loginUrlFromMain, { timeout: 30_000 }).toMatch(/^https:\/\/accounts\.google\.com\//)
      // The Google page renders a sign-in form (title "YouTube", mentions YouTube Music)
      await expect
        .poll(async () => electronApp.windows().some((w) => w.url().startsWith('https://accounts.google.com')), { timeout: 20_000 })
        .toBe(true)
      const loginWindow = electronApp.windows().find((w) => w.url().startsWith('https://accounts.google.com'))!
      await expect
        .poll(async () => await loginWindow.locator('body').innerText().catch(() => ''), { timeout: 60_000 })
        .toMatch(/Sign in|Email or phone|YouTube Music/i)

      // Closing the sign-in window resolves without signing in
      await electronApp.evaluate(({ BrowserWindow }) => {
        const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().startsWith('https://accounts.google.com'))
        w?.close()
      })
      await expect.poll(async () => await window.evaluate(() => window.__obsidianStores.app.getState().youtubeAccount?.signedIn ?? false)).toBe(false)
      // The dialog is still open with the optional sign-in options
      await expect(dialogSignedOut).toBeVisible()
      await dialogSignedOut.getByRole('button', { name: /Continue without an account/ }).click()
      await expect(dialogSignedOut).not.toBeVisible()
      await expect(window.getByRole('button', { name: 'Sign in with YouTube' })).toBeVisible()

      expect(errors, errors.join('\n')).toEqual([])
    } finally {
      await electronApp.close()
    }
  })

  test('a saved session shows the signed-in profile and can sign out', async () => {
    const userData = freshUserData('obsidian-e2e-account-saved-')
    fs.writeFileSync(path.join(userData, 'youtube-session.json'), JSON.stringify(SAVED_ACCOUNT, null, 2), 'utf8')

    const electronApp = await electron.launch({
      args: ['.'],
      cwd: projectRoot,
      env: { ...process.env, OBSIDIAN_USER_DATA: userData, NODE_ENV: 'production' }
    })
    const window = await electronApp.firstWindow()
    try {
      await window.waitForLoadState('domcontentloaded')
      await expect(window.getByText('What would you like to listen to?')).toBeVisible({ timeout: 20_000 })

      // Sidebar chip shows the account name
      await expect(window.getByText('Test Listener')).toBeVisible({ timeout: 10_000 })
      await expect(window.getByText('YouTube Music', { exact: true }).first()).toBeVisible()

      // Profile page shows account details and sync/sign-out actions
      await window.getByRole('navigation').getByRole('button', { name: 'Profile & Settings', exact: true }).click()
      await expect(window.getByText('listener@example.com')).toBeVisible({ timeout: 10_000 })
      await expect(window.getByRole('button', { name: 'Sync library' })).toBeVisible()
      await expect(window.getByRole('button', { name: 'Sign out' })).toBeVisible()
      await expect(window.getByText('Signed in to YouTube Music · personalized home feed, Liked Songs and playlists')).toBeVisible()

      // The account dialog shows the signed-in profile
      await window.getByRole('button', { name: /Test Listener/ }).click()
      const dialogSignedIn = window.getByTestId('account-dialog-signed-in')
      await expect(dialogSignedIn).toBeVisible({ timeout: 10_000 })
      await expect(dialogSignedIn.getByText('listener@example.com')).toBeVisible()
      await expect(dialogSignedIn.getByText('Signed in to YouTube Music')).toBeVisible()
      await dialogSignedIn.getByRole('button', { name: 'Done' }).click()
      await expect(dialogSignedIn).not.toBeVisible()

      // The Library import bar shows the enabled YouTube Music library button
      await window.getByRole('navigation').getByRole('button', { name: 'Library', exact: true }).click()
      const ytLibraryButton = window.getByRole('button', { name: 'YouTube Music library' })
      await expect(ytLibraryButton).toBeVisible({ timeout: 10_000 })
      expect(await ytLibraryButton.isEnabled()).toBe(true)

      // Sign out from Profile
      await window.getByRole('navigation').getByRole('button', { name: 'Profile & Settings', exact: true }).click()
      await window.getByRole('button', { name: 'Sign out' }).click()
      await expect(window.getByRole('button', { name: 'Sign in with YouTube' })).toBeVisible({ timeout: 10_000 })
      await expect(window.getByText('Not signed in')).toBeVisible()
      expect(fs.existsSync(path.join(userData, 'youtube-session.json'))).toBe(false)
    } finally {
      await electronApp.close()
    }
  })
})
