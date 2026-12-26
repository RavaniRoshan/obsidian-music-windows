import type { Track } from '@shared/types'

export const STORY_CARD_WIDTH = 1080
export const STORY_CARD_HEIGHT = 1920

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.lineTo(x + w - radius, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius)
  ctx.lineTo(x + w, y + h - radius)
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h)
  ctx.lineTo(x + radius, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius)
  ctx.lineTo(x, y + radius)
  ctx.quadraticCurveTo(x, y, x + radius, y)
  ctx.closePath()
}

/** Draws centered wrapped text and returns the y position after the last line. */
function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  startY: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number = 2
): number {
  const words = (text ?? '').split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let current = ''
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (ctx.measureText(candidate).width <= maxWidth || !current) {
      current = candidate
    } else {
      lines.push(current)
      current = word
    }
  }
  if (current) lines.push(current)
  const shown = lines.slice(0, maxLines)
  if (lines.length > maxLines) shown[maxLines - 1] = shown[maxLines - 1].replace(/…?$/, '…')
  shown.forEach((line, i) => ctx.fillText(line, centerX, startY + i * lineHeight))
  return startY + shown.length * lineHeight
}

function artworkUrlFor(track: Track): string | null {
  if (track.artworkPath) return `obsidian://artwork?path=${encodeURIComponent(track.artworkPath)}`
  if (track.thumbnailUrl) return track.thumbnailUrl
  return null
}

/**
 * Renders a 1080×1920 Instagram-Story-style card with the artwork, title, artist, lyric lines
 * and Obsidian branding, returning a PNG data URL.
 */
export async function buildStoryCardDataUrl(track: Track, lines: string[] = []): Promise<string> {
  const width = STORY_CARD_WIDTH
  const height = STORY_CARD_HEIGHT
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not create a canvas context')

  // Base background
  const baseGrad = ctx.createLinearGradient(0, 0, 0, height)
  baseGrad.addColorStop(0, '#141416')
  baseGrad.addColorStop(1, '#000000')
  ctx.fillStyle = baseGrad
  ctx.fillRect(0, 0, width, height)

  const url = artworkUrlFor(track)
  const img = url ? await loadImage(url) : null
  if (img) {
    try {
      ctx.filter = 'blur(70px) saturate(1.35)'
    } catch {
      // ignore: filter is optional
    }
    const scale = Math.max(width / img.width, height / img.height) * 1.25
    const dw = img.width * scale
    const dh = img.height * scale
    ctx.drawImage(img, (width - dw) / 2, (height - dh) / 2, dw, dh)
    ctx.filter = 'none'
    const overlay = ctx.createLinearGradient(0, 0, 0, height)
    overlay.addColorStop(0, 'rgba(0,0,0,0.5)')
    overlay.addColorStop(0.5, 'rgba(0,0,0,0.58)')
    overlay.addColorStop(1, 'rgba(0,0,0,0.96)')
    ctx.fillStyle = overlay
    ctx.fillRect(0, 0, width, height)

    // Album art with rounded corners
    const size = 620
    const ax = (width - size) / 2
    const ay = 220
    ctx.save()
    roundRect(ctx, ax, ay, size, size, 44)
    ctx.clip()
    ctx.drawImage(img, ax, ay, size, size)
    ctx.restore()
    ctx.strokeStyle = 'rgba(255,255,255,0.12)'
    ctx.lineWidth = 3
    roundRect(ctx, ax, ay, size, size, 44)
    ctx.stroke()
  }

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  // Title
  ctx.fillStyle = '#ffffff'
  ctx.font = '700 66px "Segoe UI", "Helvetica Neue", Arial, sans-serif'
  let y = wrapText(ctx, track.title, width / 2, 960, width - 160, 78, 2)

  // Artist
  ctx.fillStyle = 'rgba(255,255,255,0.78)'
  ctx.font = '500 44px "Segoe UI", "Helvetica Neue", Arial, sans-serif'
  y = wrapText(ctx, track.artist || '', width / 2, y + 34, width - 180, 56, 1)

  // Lyric lines
  if (lines.length > 0) {
    ctx.font = '600 54px "Segoe UI", "Helvetica Neue", Arial, sans-serif'
    let ly = Math.max(y + 120, 1260)
    lines.slice(0, 3).forEach((line, i) => {
      ctx.fillStyle = i === 0 ? '#ffffff' : 'rgba(255,255,255,0.62)'
      ly = wrapText(ctx, line, width / 2, ly, width - 160, 70, 2) + 26
    })
  }

  // Branding
  ctx.fillStyle = '#aea69b'
  ctx.font = '700 34px "Segoe UI", "Helvetica Neue", Arial, sans-serif'
  ctx.fillText('O B S I D I A N   M U S I C', width / 2, height - 120)
  ctx.fillStyle = 'rgba(255,255,255,0.35)'
  ctx.font = '500 26px "Segoe UI", "Helvetica Neue", Arial, sans-serif'
  ctx.fillText('for Windows', width / 2, height - 76)

  return canvas.toDataURL('image/png')
}
