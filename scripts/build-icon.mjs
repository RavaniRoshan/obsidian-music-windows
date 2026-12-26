import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pngToIco from 'png-to-ico'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = path.join(root, 'resources', 'icon.png')
const targetIco = path.join(root, 'build', 'icon.ico')
const targetPng = path.join(root, 'build', 'icon.png')

if (!fs.existsSync(source)) {
  console.error('Missing resources/icon.png')
  process.exit(1)
}
fs.mkdirSync(path.dirname(targetIco), { recursive: true })
fs.copyFileSync(source, targetPng)
const ico = await pngToIco(source)
fs.writeFileSync(targetIco, ico)
console.log(`Wrote ${targetIco} (${ico.length} bytes) and ${targetPng}`)
