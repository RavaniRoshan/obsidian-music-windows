import { protocol } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { artworkCacheDir } from '../library/LocalScanner'
import { log } from '../logging/logger'

const TAG = 'ArtworkProtocol'

export const EXT_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp'
}

/** Must be called before app ready. */
export function registerArtworkScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'obsidian',
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true }
    }
  ])
}

/**
 * Serves cached cover art to the renderer: `obsidian://artwork?path=<absolute path>`.
 * Only files inside the artwork cache directory can be read.
 */
export function registerArtworkProtocolHandler(): void {
  protocol.handle('obsidian', async (request) => {
    try {
      const url = new URL(request.url)
      if (url.hostname !== 'artwork') {
        return new Response('not found', { status: 404 })
      }
      const rawPath = url.searchParams.get('path') ?? ''
      if (!rawPath) return new Response('missing path', { status: 400 })
      const cacheRoot = path.resolve(artworkCacheDir())
      const coversRoot = path.resolve(path.join(path.dirname(cacheRoot), 'covers'))
      const resolved = path.resolve(rawPath)
      const lower = resolved.toLowerCase()
      const isInside = (root: string): boolean => lower.startsWith(root.toLowerCase() + path.sep)
      if (!isInside(cacheRoot) && !isInside(coversRoot)) {
        return new Response('forbidden', { status: 403 })
      }
      if (!fs.existsSync(resolved)) return new Response('not found', { status: 404 })
      const data = fs.readFileSync(resolved)
      const mime = EXT_MIME[path.extname(resolved).toLowerCase()] ?? 'image/jpeg'
      return new Response(data, { headers: { 'Content-Type': mime, 'Cache-Control': 'max-age=31536000' } })
    } catch (error) {
      log.warn(TAG, `Artwork request failed: ${error instanceof Error ? error.message : String(error)}`)
      return new Response('error', { status: 500 })
    }
  })
}
