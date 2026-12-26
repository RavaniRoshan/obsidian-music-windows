/**
 * Shared HTTP plumbing for the lyric providers (port of core/data/lyrics/LyricsHttp.kt).
 */
export const LYRICS_AGENT = 'Obsidian/1.0'
export const LYRICS_TIMEOUT_MS = 6000

/** Body of a successful GET, or null for any failure at all. */
export async function lyricsGet(url: string, timeoutMs: number = LYRICS_TIMEOUT_MS): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': LYRICS_AGENT,
        Accept: 'application/json, application/xml, text/xml, text/plain, */*'
      },
      signal: AbortSignal.timeout(timeoutMs)
    })
    return res.ok ? await res.text() : null
  } catch {
    return null
  }
}

/** Authenticated provider GET without service-specific browser headers. */
export async function lyricsGetBearer(url: string, bearer: string, timeoutMs: number = 15_000): Promise<string | null> {
  if (!bearer || !bearer.trim()) return null
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': LYRICS_AGENT,
        Accept: 'application/json, text/plain, */*',
        Authorization: `Bearer ${bearer}`
      },
      signal: AbortSignal.timeout(timeoutMs)
    })
    return res.ok ? await res.text() : null
  } catch {
    return null
  }
}

/** [lyricsGet] with a bearer token and Apple Music web player headers. */
export async function lyricsGetAuthorized(url: string, bearer: string, timeoutMs: number = LYRICS_TIMEOUT_MS): Promise<string | null> {
  if (!bearer || !bearer.trim()) return null
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': LYRICS_AGENT,
        Accept: 'application/json',
        Authorization: `Bearer ${bearer}`,
        Origin: 'https://music.apple.com',
        Referer: 'https://music.apple.com/'
      },
      signal: AbortSignal.timeout(timeoutMs)
    })
    return res.ok ? await res.text() : null
  } catch {
    return null
  }
}

export function safeJsonParse<T = unknown>(raw: string | null | undefined): T | null {
  if (!raw) return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}
