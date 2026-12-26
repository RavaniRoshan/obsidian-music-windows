import { beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  consumePendingOpenRequests,
  handleOpenRequestArgv,
  parseOpenRequests,
  resetOpenRequestsForTests
} from '../../src/main/windows/deepLinks'
import { setBroadcast } from '../../src/main/events'
import { optionalString, requireFiniteNumber, requireObject, requireString, requireStringArray } from '../../src/main/ipc/validate'

describe('parseOpenRequests', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'obsidian-open-'))
  const mp3 = path.join(tmp, 'Song One.mp3')
  const txt = path.join(tmp, 'notes.txt')
  fs.writeFileSync(mp3, 'x')
  fs.writeFileSync(txt, 'x')

  it('parses obsidian:// URLs and jump list actions', () => {
    expect(parseOpenRequests(['obsidian://play?v=JCf7lKL1UQ4', '--obsidian-action=search'])).toEqual([
      { type: 'url', url: 'obsidian://play?v=JCf7lKL1UQ4' },
      { type: 'action', action: 'search' }
    ])
    expect(parseOpenRequests(['OBSIDIAN://library'])).toEqual([{ type: 'url', url: 'OBSIDIAN://library' }])
  })

  it('parses existing audio files and ignores other arguments', () => {
    const requests = parseOpenRequests([
      'C:\\Program Files\\Obsidian Music\\Obsidian Music.exe',
      '--inspect',
      '--allow-file-access-from-files',
      mp3,
      txt,
      path.join(tmp, 'missing.mp3'),
      ''
    ])
    expect(requests).toEqual([{ type: 'file', path: path.resolve(mp3) }])
  })

  it('ignores everything when there is nothing to open', () => {
    expect(parseOpenRequests(['electron.exe', '.', '--enable-logging'])).toEqual([])
    expect(parseOpenRequests([])).toEqual([])
  })
})

describe('open request queue', () => {
  let events: { channel: string; payload: unknown }[] = []
  beforeEach(() => {
    resetOpenRequestsForTests()
    events = []
    setBroadcast((channel, payload) => events.push({ channel, payload }))
  })

  it('queues requests until the renderer is ready, then drains them', () => {
    handleOpenRequestArgv(['obsidian://play?v=aaaaaaaaaaa'])
    handleOpenRequestArgv(['obsidian://search?q=hello'])
    expect(events).toEqual([])
    const drained = consumePendingOpenRequests()
    expect(drained).toEqual([
      { type: 'url', url: 'obsidian://play?v=aaaaaaaaaaa' },
      { type: 'url', url: 'obsidian://search?q=hello' }
    ])
    expect(consumePendingOpenRequests()).toEqual([])
  })

  it('broadcasts requests after the renderer is ready', () => {
    consumePendingOpenRequests()
    handleOpenRequestArgv(['--obsidian-action=discover'])
    expect(events).toEqual([{ channel: 'event:openRequest', payload: { type: 'action', action: 'discover' } }])
  })
})

describe('IPC validators', () => {
  it('requireString / optionalString validate type and length', () => {
    expect(requireString('hello', 'name')).toBe('hello')
    expect(() => requireString(123, 'name')).toThrow('name must be a string')
    expect(() => requireString('x'.repeat(11), 'name', 10)).toThrow('name is too long')
    expect(optionalString(null, 'x')).toBeNull()
    expect(optionalString(undefined, 'x')).toBeNull()
    expect(optionalString('ok', 'x')).toBe('ok')
    expect(() => optionalString(5, 'x')).toThrow('x must be a string')
  })

  it('requireFiniteNumber rejects NaN/Infinity/strings', () => {
    expect(requireFiniteNumber(3.5, 'gain')).toBe(3.5)
    expect(() => requireFiniteNumber(Number.NaN, 'gain')).toThrow('gain must be a finite number')
    expect(() => requireFiniteNumber(Number.POSITIVE_INFINITY, 'gain')).toThrow('gain must be a finite number')
    expect(() => requireFiniteNumber('3', 'gain')).toThrow('gain must be a finite number')
  })

  it('requireStringArray validates every item', () => {
    expect(requireStringArray(['a', 'b'], 'paths')).toEqual(['a', 'b'])
    expect(() => requireStringArray('a', 'paths')).toThrow('paths must be an array')
    expect(() => requireStringArray(['a', 2], 'paths')).toThrow('paths[1] must be a string')
    expect(() => requireStringArray(['a', 'b', 'c'], 'paths', 2)).toThrow('paths has too many items')
  })

  it('requireObject rejects arrays and primitives', () => {
    expect(requireObject({ a: 1 }, 'track')).toEqual({ a: 1 })
    expect(() => requireObject([], 'track')).toThrow('track must be an object')
    expect(() => requireObject('x', 'track')).toThrow('track must be an object')
  })
})
