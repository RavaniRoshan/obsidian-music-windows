import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..')
const outDir = path.join(root, 'resources')
fs.mkdirSync(outDir, { recursive: true })

function crc32(buf) {
  let table = crc32.table
  if (!table) {
    table = crc32.table = new Int32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      table[n] = c
    }
  }
  let c = -1
  for (let i = 0; i < buf.length; i++) c = table[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ -1) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const typeBuf = Buffer.from(type, 'ascii')
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([len, typeBuf, data, crcBuf])
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  const stride = width * 4
  const raw = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
  }
  const idat = zlib.deflateSync(raw, { level: 9 })
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))])
}

/** Draws a shape into an RGBA buffer using 4x4 supersampling for smooth edges. */
function draw(size, inside, color = [255, 255, 255], alphaScale = 1) {
  const buf = Buffer.alloc(size * size * 4)
  const samples = 4
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let hit = 0
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const px = x + (sx + 0.5) / samples
          const py = y + (sy + 0.5) / samples
          if (inside(px, py, size)) hit++
        }
      }
      const coverage = hit / (samples * samples)
      const idx = (y * size + x) * 4
      buf[idx] = color[0]
      buf[idx + 1] = color[1]
      buf[idx + 2] = color[2]
      buf[idx + 3] = Math.round(255 * coverage * alphaScale)
    }
  }
  return buf
}

function write(name, size, inside, color = [255, 255, 255], alphaScale = 1) {
  const png = encodePng(size, size, draw(size, inside, color, alphaScale))
  fs.writeFileSync(path.join(outDir, name), png)
  console.log(`Wrote resources/${name} (${png.length} bytes)`)
}

// Triangle helper: right-pointing triangle inside the box [x0..x1] x [y0..y1]
function rightTriangle(px, py, x0, y0, x1, y1) {
  if (px < x0 || px > x1 || py < y0 || py > y1) return false
  const t = (px - x0) / (x1 - x0)
  const half = ((y1 - y0) / 2) * (1 - t)
  const mid = (y0 + y1) / 2
  return py >= mid - half && py <= mid + half
}
function leftTriangle(px, py, x0, y0, x1, y1) {
  if (px < x0 || px > x1 || py < y0 || py > y1) return false
  const t = 1 - (px - x0) / (x1 - x0)
  const half = ((y1 - y0) / 2) * (1 - t)
  const mid = (y0 + y1) / 2
  return py >= mid - half && py <= mid + half
}

write('thumbar-play.png', 16, (x, y) => rightTriangle(x, y, 3.5, 2.5, 13.5, 13.5))
write('thumbar-pause.png', 16, (x, y) => (x >= 3.5 && x <= 6.5 && y >= 2.5 && y <= 13.5) || (x >= 9.5 && x <= 12.5 && y >= 2.5 && y <= 13.5))
write('thumbar-next.png', 16, (x, y) => rightTriangle(x, y, 2, 3.5, 10, 12.5) || (x >= 11.5 && x <= 13.5 && y >= 3 && y <= 13))
write('thumbar-prev.png', 16, (x, y) => leftTriangle(x, y, 6, 3.5, 14, 12.5) || (x >= 2.5 && x <= 4.5 && y >= 3 && y <= 13))

// Tray icon: the Obsidian ring glyph (white ring with a tilted inner oval, like the app logo)
const traySize = 32
write('tray.png', traySize, (x, y) => {
  const cx = 16
  const cy = 16
  const dx = x - cx
  const dy = y - cy
  // outer diamond-ish ring
  const outer = Math.abs(dx) / 12 + Math.abs(dy) / 14
  const inner = Math.abs(dx) / 9.5 + Math.abs(dy) / 11.5
  const ring = outer <= 1 && inner >= 1
  // tilted inner oval (ring)
  const ang = -0.5
  const rx = dx * Math.cos(ang) - dy * Math.sin(ang)
  const ry = dx * Math.sin(ang) + dy * Math.cos(ang)
  const ovalOuter = (rx / 6) ** 2 + (ry / 4) ** 2 <= 1
  const ovalInner = (rx / 4) ** 2 + (ry / 2.2) ** 2 <= 1
  const ovalRing = ovalOuter && !ovalInner
  return ring || ovalRing
})
