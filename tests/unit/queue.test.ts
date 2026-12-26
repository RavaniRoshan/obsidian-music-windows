import { describe, expect, it } from 'vitest'
import { buildShuffledQueue, canContinueWithRadio, ensureDifferentOrder, hashString, isBoundedSourceType, seededRandom, sessionSeed, shuffleOrder, startingAt } from '../../src/shared/queue'

describe('queue helpers (port of QueueContext.QueueSession)', () => {
  it('classifies bounded vs continuous source types like Android', () => {
    expect(isBoundedSourceType('PLAYLIST')).toBe(true)
    expect(isBoundedSourceType('LIKED_SONGS')).toBe(true)
    expect(isBoundedSourceType('ALBUM')).toBe(true)
    expect(isBoundedSourceType('ARTIST')).toBe(true)
    expect(isBoundedSourceType('FOLDER')).toBe(true)
    expect(isBoundedSourceType('REMOTE_PLAYLIST')).toBe(true)
    expect(isBoundedSourceType('SINGLE_TRACK')).toBe(false)
    expect(isBoundedSourceType('SEARCH')).toBe(false)
    expect(isBoundedSourceType('HOME_FEED')).toBe(false)
    expect(isBoundedSourceType('DISCOVER')).toBe(false)
  })

  it('radio continuation mirrors Android QueueContext.mayAppendRadio/continuesAfterPlaylist', () => {
    expect(canContinueWithRadio('SEARCH')).toBe(true)
    expect(canContinueWithRadio('HOME_FEED')).toBe(true)
    expect(canContinueWithRadio('SINGLE_TRACK')).toBe(true)
    expect(canContinueWithRadio('DISCOVER')).toBe(true)
    expect(canContinueWithRadio('PLAYLIST')).toBe(true)
    expect(canContinueWithRadio('REMOTE_PLAYLIST')).toBe(true)
    expect(canContinueWithRadio('LIKED_SONGS')).toBe(false)
    expect(canContinueWithRadio('ALBUM')).toBe(false)
    expect(canContinueWithRadio('ARTIST')).toBe(false)
    expect(canContinueWithRadio('FOLDER')).toBe(false)
    expect(canContinueWithRadio('LOCAL')).toBe(false)
  })

  it('seededRandom is deterministic', () => {
    const a = seededRandom(42)
    const b = seededRandom(42)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
    const vals = Array.from({ length: 20 }, () => a())
    expect(vals.every((v) => v >= 0 && v < 1)).toBe(true)
  })

  it('shuffleOrder returns a deterministic full permutation', () => {
    const order = shuffleOrder(10, 12345)
    expect(order.slice().sort((x, y) => x - y)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(shuffleOrder(10, 12345)).toEqual(order)
    expect(shuffleOrder(10, 54321)).not.toEqual(order)
    expect(shuffleOrder(0, 1)).toEqual([])
    expect(shuffleOrder(1, 1)).toEqual([0])
    expect(shuffleOrder(2, 0)).toHaveLength(2)
  })

  it('buildShuffledQueue keeps every track exactly once and points at the selected track', () => {
    const tracks = ['a', 'b', 'c', 'd', 'e'].map((v) => ({ videoId: v, title: v, artist: '' }))
    const { queue, index } = buildShuffledQueue(tracks, 2, 999, (t) => t.videoId)
    expect(queue.map((t) => t.videoId).sort()).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(index).toBe(0)
    expect(queue[0].videoId).toBe('c')
    // no duplicates
    expect(new Set(queue.map((t) => t.videoId)).size).toBe(5)
  })

  it('handles empty and single-track queues', () => {
    expect(buildShuffledQueue([], 0, 1)).toEqual({ queue: [], index: -1 })
    const single = [{ videoId: 'x', title: 'x', artist: '' }]
    const res = buildShuffledQueue(single, 0, 1, (t) => t.videoId)
    expect(res.queue).toEqual(single)
    expect(res.index).toBe(0)
  })

  it('sessionSeed is stable for the same source and decorrelated otherwise', () => {
    const ids = ['a', 'b', 'c']
    const s1 = sessionSeed('PLAYLIST', '1', ids, 0)
    const s2 = sessionSeed('PLAYLIST', '1', ids, 0)
    const s3 = sessionSeed('PLAYLIST', '1', ids, 5)
    const s4 = sessionSeed('PLAYLIST', '2', ids, 0)
    const s5 = sessionSeed('ALBUM', '1', ids, 0)
    expect(s1).toBe(s2)
    expect(s1).not.toBe(s3)
    expect(s1).not.toBe(s4)
    expect(s1).not.toBe(s5)
    expect(s1).toBeGreaterThanOrEqual(0)
    expect(s1).toBeLessThanOrEqual(0xffffffff)
  })

  it('different cycles produce different permutations for the same source', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f']
    const base = sessionSeed('PLAYLIST', 'pl', ids, 123)
    const cycle0 = shuffleOrder(ids.length, base)
    const cycle1 = shuffleOrder(ids.length, (base + Math.imul(1, 2654435761)) >>> 0)
    const cycle2 = shuffleOrder(ids.length, (base + Math.imul(2, 2654435761)) >>> 0)
    expect(cycle0).not.toEqual(cycle1)
    expect(cycle1).not.toEqual(cycle2)
    // every cycle is still a full permutation
    for (const c of [cycle0, cycle1, cycle2]) expect(c.slice().sort((x, y) => x - y)).toEqual([0, 1, 2, 3, 4, 5])
  })

  it('startingAt rotates the list', () => {
    expect(startingAt([1, 2, 3, 4], 0)).toEqual([1, 2, 3, 4])
    expect(startingAt([1, 2, 3, 4], 2)).toEqual([3, 4, 1, 2])
    expect(startingAt([1, 2, 3, 4], 9)).toEqual([1, 2, 3, 4])
  })

  it('ensureDifferentOrder rotates an identity permutation', () => {
    expect(ensureDifferentOrder([0, 1, 2])).toEqual([1, 2, 0])
    expect(ensureDifferentOrder([1, 0, 2])).toEqual([1, 0, 2])
    expect(ensureDifferentOrder([0])).toEqual([0])
  })

  it('hashString is stable and 32-bit', () => {
    expect(hashString('abc')).toBe(hashString('abc'))
    expect(hashString('abc')).not.toBe(hashString('abd'))
    expect(hashString('abc')).toBeGreaterThanOrEqual(0)
    expect(hashString('abc')).toBeLessThanOrEqual(0xffffffff)
  })
})
