import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(__dirname, '../..')
const nsh = fs.readFileSync(path.join(root, 'build', 'installer.nsh'), 'utf8')
const builderYml = fs.readFileSync(path.join(root, 'electron-builder.yml'), 'utf8')

describe('NSIS uninstall data-removal option', () => {
  it('defines a customUnInstall macro that offers to remove app data and downloads', () => {
    expect(nsh).toContain('!macro customUnInstall')
    expect(nsh).toContain('RMDir /r "$APPDATA\\Obsidian Music"')
    expect(nsh).toContain('RMDir /r "$PROFILE\\Music\\Obsidian"')
    expect(nsh).toMatch(/MessageBox MB_YESNO.*Remove Obsidian Music app data/i)
    expect(nsh).toMatch(/MessageBox MB_YESNO.*downloaded music/i)
    // Default answer is No for both prompts (user must opt in)
    expect(nsh).toContain('/SD IDNO')
  })

  it('skips the prompts during auto-update (--updated) and in silent mode', () => {
    expect(nsh).toContain('--updated')
    expect(nsh).toContain('${If} ${Errors}')
    expect(nsh).toContain('${IfNot} ${Silent}')
  })

  it('is referenced by electron-builder nsis.include and does not force data deletion', () => {
    expect(builderYml).toContain('include: build/installer.nsh')
    expect(builderYml).toContain('deleteAppDataOnUninstall: false')
  })
})
