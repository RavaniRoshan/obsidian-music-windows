import { describe, expect, it } from 'vitest'
import crypto from 'node:crypto'
import { decryptSaavnUrl, isCoolingDown, recordFailure, recordSuccess, resetJioSaavnStateForTests, selectBestSaavnStream, COOLDOWN_MS } from '../../src/main/sources/jiosaavn/JioSaavnService'

function encryptSaavnUrl(plain: string): string {
  const key = Buffer.from('38346591', 'utf8')
  const cipher = crypto.createCipheriv('des-ede3-ecb', Buffer.concat([key, key, key]), null)
  cipher.setAutoPadding(true)
  return Buffer.concat([cipher.update(Buffer.from(plain, 'utf8')), cipher.final()]).toString('base64')
}

describe('JioSaavn service helpers', () => {
  it('decrypts the DES/ECB encrypted media URL', () => {
    const original = 'https://aac.saavncdn.com/123/abc_96.mp4'
    const encrypted = encryptSaavnUrl(original)
    expect(decryptSaavnUrl(encrypted)).toBe(original)
  })
  it('returns empty string for invalid input', () => {
    expect(decryptSaavnUrl('')).toBe('')
    expect(decryptSaavnUrl('not-valid-base64-!!!')).toBe('')
  })
  it('upgrades to 320 only when the song supports it', () => {
    const base = 'https://aac.saavncdn.com/123/abc_96.mp4'
    expect(selectBestSaavnStream(base, false)).toEqual({ url: base, kbps: 96 })
    expect(selectBestSaavnStream(base, true)).toEqual({ url: 'https://aac.saavncdn.com/123/abc_320.mp4', kbps: 320 })
    expect(selectBestSaavnStream('https://x/y_160.mp4?x=1', true)).toEqual({ url: 'https://x/y_320.mp4?x=1', kbps: 320 })
    expect(selectBestSaavnStream('https://x/stream_96.mp4', false)).toEqual({ url: 'https://x/stream_96.mp4', kbps: 96 })
  })
  it('keeps URL unchanged when no rendition token is present', () => {
    expect(selectBestSaavnStream('https://cdn.example/abc', true)).toEqual({ url: 'https://cdn.example/abc', kbps: null })
    expect(selectBestSaavnStream('', true)).toBeNull()
  })
  it('enters a 45s cooldown after 3 consecutive failures', () => {
    resetJioSaavnStateForTests()
    const now = 1_000_000
    recordFailure(now)
    recordFailure(now)
    expect(isCoolingDown(now)).toBe(false)
    recordFailure(now)
    expect(isCoolingDown(now)).toBe(true)
    expect(isCoolingDown(now + COOLDOWN_MS - 1)).toBe(true)
    expect(isCoolingDown(now + COOLDOWN_MS)).toBe(false)
    recordSuccess()
    expect(isCoolingDown(now)).toBe(false)
    resetJioSaavnStateForTests()
  })
})
