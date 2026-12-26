import { describe, expect, it } from 'vitest'
import { desEcbDecrypt, desEcbEncrypt, desKeySchedule } from '../../src/main/sources/jiosaavn/des'

function hex(s: string): Uint8Array {
  return new Uint8Array(Buffer.from(s, 'hex'))
}
function toHex(b: Uint8Array): string {
  return Buffer.from(b).toString('hex')
}

describe('pure-JS DES-ECB', () => {
  it('matches the classic DES test vector (FIPS 46 example)', () => {
    // Key 133457799BBCDFF1, plaintext 0123456789ABCDEF → ciphertext 85E813540F0AB405
    const key = hex('133457799BBCDFF1')
    const subkeys = desKeySchedule(key)
    expect(subkeys.length).toBe(16)
    expect(subkeys[0].length).toBe(48)
    const plain = hex('0123456789ABCDEF')
    // desEcbEncrypt applies PKCS#5 padding, so the first 8-byte block is the classic vector
    const cipher = desEcbEncrypt(plain, key)
    expect(cipher.length).toBe(16)
    expect(toHex(cipher.subarray(0, 8))).toBe('85e813540f0ab405')
    // Decrypting the raw 8-byte block returns the original 8 bytes (last byte 0xEF is not valid padding)
    expect(toHex(desEcbDecrypt(cipher.subarray(0, 8), key))).toBe('0123456789abcdef')
    // And the full padded ciphertext round-trips
    expect(toHex(desEcbDecrypt(cipher, key))).toBe('0123456789abcdef')
  })

  it('round-trips with PKCS#5 padding', () => {
    const key = new Uint8Array(Buffer.from('38346591', 'utf8'))
    for (const text of ['https://aac.saavncdn.com/871/c2febd353f3a076a406fa37510f31f9f_96.mp4', 'a', '12345678', '1234567890123456']) {
      const plain = new Uint8Array(Buffer.from(text, 'utf8'))
      const cipher = desEcbEncrypt(plain, key)
      expect(cipher.length % 8).toBe(0)
      const decrypted = desEcbDecrypt(cipher, key)
      expect(Buffer.from(decrypted).toString('utf8')).toBe(text)
    }
  })

  it('rejects invalid ciphertext lengths and keys', () => {
    const key = new Uint8Array(8).fill(1)
    expect(() => desEcbDecrypt(new Uint8Array(0), key)).toThrow('empty')
    expect(() => desEcbDecrypt(new Uint8Array(5), key)).toThrow('multiple of 8')
    expect(() => desKeySchedule(new Uint8Array(7))).toThrow('8 bytes')
    expect(() => desEcbEncrypt(new Uint8Array(1), new Uint8Array(4))).toThrow('8 bytes')
  })
})
