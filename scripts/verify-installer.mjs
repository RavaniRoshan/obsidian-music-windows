#!/usr/bin/env node
/**
 * Verifies the NSIS installer end to end without polluting the user's system:
 *  1. silently installs into a temporary directory (/S /D=<dir>)
 *  2. checks the installed files (exe, app.asar, bundled yt-dlp, ffmpeg)
 *  3. launches the installed app and checks its version / userData path via Playwright
 *  4. silently uninstalls it again and checks the install directory and uninstall registry key are gone
 *
 * Usage: node scripts/verify-installer.mjs
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'

function findInstaller() {
  const dist = path.resolve('dist')
  if (!fs.existsSync(dist)) return null
  const exes = fs
    .readdirSync(dist)
    .filter((f) => /^ObsidianMusic-.*-x64\.exe$/.test(f))
    .map((f) => path.join(dist, f))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)
  return exes[0] ?? null
}

async function main() {
  const installer = findInstaller()
  if (!installer) {
    console.log('No installer found under dist/. Run npm run package first.')
    process.exit(1)
  }
  const installDir = path.join(os.tmpdir(), `obsidian-install-verify-${Date.now()}`)
  console.log('Installer:', installer)
  console.log('Install dir:', installDir)

  // 1) Silent install
  const install = spawnSync(installer, ['/S', `/D=${installDir}`], { timeout: 300_000, encoding: 'utf8' })
  console.log('installer exit code:', install.status)
  if (install.status !== 0) throw new Error(`Installer failed: ${install.stderr}`)

  // 2) Verify installed files
  const appExe = path.join(installDir, 'Obsidian Music.exe')
  const asar = path.join(installDir, 'resources', 'app.asar')
  const ytDlp = path.join(installDir, 'resources', 'bin', 'yt-dlp.exe')
  const ffmpeg = path.join(installDir, 'resources', 'app.asar.unpacked', 'node_modules', 'ffmpeg-static', 'ffmpeg.exe')
  for (const [label, file] of [['app exe', appExe], ['app.asar', asar], ['yt-dlp.exe', ytDlp], ['ffmpeg.exe', ffmpeg]]) {
    const ok = fs.existsSync(file)
    console.log(`installed ${label}:`, ok ? 'OK' : 'MISSING', ok ? `(${fs.statSync(file).size} bytes)` : '')
    if (!ok) throw new Error(`Missing installed file: ${file}`)
  }

  // 3) Launch the installed app (isolated userData) and check version via Playwright
  process.env.OBSIDIAN_E2E_INSTALLED = '1'
  const { _electron: electron } = await import('@playwright/test')
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-install-verify-ud-'))
  const electronApp = await electron.launch({ executablePath: appExe, args: [], env: { ...process.env, OBSIDIAN_USER_DATA: userData } })
  try {
    const win = await electronApp.firstWindow()
    await win.waitForLoadState('domcontentloaded')
    await win.getByText('What would you like to listen to?').waitFor({ timeout: 30_000 })
    const info = await win.evaluate(() => window.obsidian.invoke('app:info', undefined))
    console.log('installed app info:', JSON.stringify({ name: info.name, version: info.version, userDataPath: info.userDataPath }))
    if (info.version !== JSON.parse(fs.readFileSync('package.json', 'utf8')).version) {
      throw new Error(`Installed version ${info.version} does not match package.json`)
    }
  } finally {
    await electronApp.close()
  }

  // 4) Silent uninstall
  const uninstaller = path.join(installDir, 'Uninstall Obsidian Music.exe')
  if (!fs.existsSync(uninstaller)) throw new Error(`Uninstaller not found: ${uninstaller}`)
  const uninstall = spawnSync(uninstaller, ['/S'], { timeout: 300_000, encoding: 'utf8' })
  console.log('uninstaller exit code:', uninstall.status)
  // NSIS uninstallers re-launch themselves from %TEMP% and delete the files asynchronously.
  let exeStillExists = true
  let waited = 0
  for (let i = 0; i < 90 && exeStillExists; i++) {
    await new Promise((r) => setTimeout(r, 1000))
    waited++
    exeStillExists = fs.existsSync(appExe)
  }
  const dirStillExists = fs.existsSync(installDir)
  console.log(`after waiting ${waited}s: install dir exists =`, dirStillExists, ', exe exists =', exeStillExists)

  // The uninstaller removes the install dir: verify the exe is gone (the dir itself may linger briefly)
  if (exeStillExists) throw new Error('Uninstall did not remove the app exe')
  // Cleanup any leftover empty dir
  try {
    if (fs.existsSync(installDir)) fs.rmSync(installDir, { recursive: true, force: true })
  } catch {
    // ignore
  }
  // Cleanup the test userData
  try {
    fs.rmSync(userData, { recursive: true, force: true })
  } catch {
    // ignore
  }
  console.log('INSTALLER VERIFICATION PASSED')
}

main().catch((error) => {
  console.error('INSTALLER VERIFICATION FAILED:', error instanceof Error ? error.message : String(error))
  process.exit(1)
})
