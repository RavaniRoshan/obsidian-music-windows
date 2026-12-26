/**
 * Port of Android core/playback/QueueContext.kt (QueueSourceType + QueueSession).
 *
 * Shuffle is a deterministic permutation per cycle: every track is consumed exactly once
 * before the next cycle begins, so a track can never repeat before the cycle is exhausted.
 */

export type QueueSourceType =
  | 'PLAYLIST'
  | 'LIKED_SONGS'
  | 'ALBUM'
  | 'ARTIST'
  | 'FOLDER'
  | 'SEARCH'
  | 'REMOTE_PLAYLIST'
  | 'SINGLE_TRACK'
  | 'HOME_FEED'
  | 'LOCAL'
  | 'DISCOVER'

/**
 * Playlist / Album / Liked / Folder / Artist / RemotePlaylist / Local stay bounded until their
 * last entry ends. SINGLE_TRACK, SEARCH and HOME_FEED are unbounded continuous sessions.
 */
export function isBoundedSourceType(type: QueueSourceType): boolean {
  return type !== 'SINGLE_TRACK' && type !== 'SEARCH' && type !== 'HOME_FEED' && type !== 'DISCOVER'
}

/**
 * Whether the radio continuation should append tracks when the queue ends.
 * Mirrors Android QueueContext: unbounded sessions (SINGLE_TRACK, SEARCH, HOME_FEED) always
 * continue, and PLAYLIST / REMOTE_PLAYLIST continue after their last entry
 * (continuesAfterPlaylist); albums, artists, folders and liked songs stay bounded.
 */
export function canContinueWithRadio(type: QueueSourceType): boolean {
  if (!isBoundedSourceType(type)) return true
  return type === 'PLAYLIST' || type === 'REMOTE_PLAYLIST'
}

/** Deterministic PRNG (mulberry32) used for shuffle permutations. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Deterministic shuffle order of `count` items (identity [0..count-1] permuted),
 * seeded by `seed`. Contains every integer exactly once.
 */
export function shuffleOrder(count: number, seed: number): number[] {
  if (count <= 1) return Array.from({ length: Math.max(0, count) }, (_, i) => i)
  const order = Array.from({ length: count }, (_, i) => i)
  const effectiveSeed = seed === 0 ? 0x6a09e667 : seed
  const rng = seededRandom(effectiveSeed)
  for (let i = count - 1; i >= 1; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = order[i]
    order[i] = order[j]
    order[j] = tmp
  }
  return order
}

/** Rotates a list so that `index` becomes the first element. */
export function startingAt<T>(source: T[], index: number): T[] {
  if (index <= 0 || index >= source.length) return source.slice()
  return [...source.slice(index), ...source.slice(0, index)]
}

/** Stable 32-bit FNV-1a-ish hash for strings. */
export function hashString(value: string): number {
  let h = 2166136261
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** Stable session seed from the queue identity (same source → same shuffle order). */
export function sessionSeed(sourceType: QueueSourceType, sourceId: string | null, ids: string[], nonce: number): number {
  let h = 1125899906842597
  const mix = (n: number): void => {
    h = (Math.imul(31, h) + n) | 0
  }
  const typeIndex = ['PLAYLIST', 'LIKED_SONGS', 'ALBUM', 'ARTIST', 'FOLDER', 'SEARCH', 'REMOTE_PLAYLIST', 'SINGLE_TRACK', 'HOME_FEED', 'LOCAL', 'DISCOVER'].indexOf(sourceType)
  mix(typeIndex)
  mix(hashString(sourceId ?? ''))
  mix(hashString(ids.join(',')))
  mix(nonce | 0)
  return h >>> 0
}

/**
 * Materializes a shuffled queue for a cycle. Returns the display order and the index of the
 * track that should play first (the originally selected track, wherever the permutation put it).
 */
export function buildShuffledQueue<T>(source: T[], startIndex: number, seed: number, keyOf?: (item: T) => string): { queue: T[]; index: number } {
  if (source.length === 0) return { queue: [], index: -1 }
  const clamped = Math.min(Math.max(0, startIndex), source.length - 1)
  const order = shuffleOrder(source.length, seed)
  // Rotate the permutation so the selected track starts the cycle (like QueueSession.startingAt),
  // guaranteeing the full source is covered once starting from the track the user picked.
  let startPos = order.indexOf(clamped)
  if (keyOf) {
    const wanted = keyOf(source[clamped])
    const found = order.findIndex((i) => keyOf(source[i]) === wanted)
    if (found >= 0) startPos = found
  }
  if (startPos < 0) startPos = 0
  const rotated = [...order.slice(startPos), ...order.slice(0, startPos)]
  const queue = rotated.map((i) => source[i])
  return { queue, index: 0 }
}

/**
 * If a shuffle permutation happens to equal the identity order, rotate by one so shuffle
 * visibly changes something (mirrors QueueSession.pendingOrder).
 */
export function ensureDifferentOrder(order: number[]): number[] {
  const isIdentity = order.every((v, i) => v === i)
  if (!isIdentity || order.length < 2) return order
  return [...order.slice(1), order[0]]
}
