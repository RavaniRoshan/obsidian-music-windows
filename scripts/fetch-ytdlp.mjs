#!/usr/bin/env node
/**
 * Downloads the yt-dlp.exe sidecar used for YouTube stream extraction into ./tools/yt-dlp.exe.
 * Packaged builds bundle it at resources/bin/yt-dlp.exe (see electron-builder.yml extraResources).
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const target = path.join(root, 'tools', process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp')
const url = process.env.YTDLP_URL || 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe'

async function main() {
  if (fs.existsSync(target) && process.argv.includes('--force') === false) {
    console.log(`yt-dlp already present at ${target} (use --force to re-download)`)
    return
  }
  fs.mkdirSync(path.dirname(target), { recursive: true })
  console.log(`Downloading ${url} ...`)
  const res = await fetch(url, { redirect: 'follow' })
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`)
  const buf = Buffer.from(await res.arrayBuffer())
  fs.writeFileSync(target, buf)
  console.log(`Saved ${target} (${buf.length} bytes)`)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
