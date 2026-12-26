import { beforeEach, describe, expect, it } from 'vitest'
import {
  FRESH_TTL_MS,
  NEGATIVE_COOLDOWN_MS,
  STALE_FALLBACK_TTL_MS,
  clearDnsCache,
  createObsidianLookup,
  isPublicInternetHost,
  isSinkholeResponse,
  lookupViaDoh,
  lookupWithFallback,
  orderAddresses,
  parseDohJsonAddresses,
  parseLiteralAddress,
  type ResolvedAddress
} from '../../src/main/network/ObsidianDns'

describe('ObsidianDns helpers (port of NetworkModule.ObsidianDns)', () => {
  it('isPublicInternetHost rejects local names and literals', () => {
    expect(isPublicInternetHost('music.youtube.com')).toBe(true)
    expect(isPublicInternetHost('example.org.')).toBe(true)
    expect(isPublicInternetHost('localhost')).toBe(false)
    expect(isPublicInternetHost('my-pc.local')).toBe(false)
    expect(isPublicInternetHost('printer.lan')).toBe(false)
    expect(isPublicInternetHost('nas.home')).toBe(false)
    expect(isPublicInternetHost('1.1.1.1')).toBe(false)
    expect(isPublicInternetHost('::1')).toBe(false)
    expect(isPublicInternetHost('singleword')).toBe(false)
    expect(isPublicInternetHost('')).toBe(false)
  })
  it('orders IPv4 addresses first and keeps IPv6 as fallback', () => {
    const input: ResolvedAddress[] = [
      { address: '2606:4700::1111', family: 6 },
      { address: '93.184.216.34', family: 4 },
      { address: '2606:4700::1001', family: 6 },
      { address: '1.2.3.4', family: 4 }
    ]
    expect(orderAddresses(input).map((a) => a.address)).toEqual(['93.184.216.34', '1.2.3.4', '2606:4700::1111', '2606:4700::1001'])
    expect(orderAddresses([])).toEqual([])
  })
  it('detects loopback sinkholes for public hostnames', () => {
    expect(isSinkholeResponse('music.youtube.com', [{ address: '127.0.0.1', family: 4 }])).toBe(true)
    expect(isSinkholeResponse('music.youtube.com', [{ address: '93.184.216.34', family: 4 }])).toBe(false)
    expect(isSinkholeResponse('localhost', [{ address: '127.0.0.1', family: 4 }])).toBe(false)
    expect(isSinkholeResponse('music.youtube.com', [])).toBe(false)
    expect(isSinkholeResponse('music.youtube.com', [{ address: '::1', family: 6 }])).toBe(true)
  })
  it('parses DoH JSON answers for A/AAAA and skips local addresses', () => {
    const body = JSON.stringify({
      Answer: [
        { type: 1, data: '93.184.216.34' },
        { type: 28, data: '2606:2800:220:1:248:1893:25c8:1946' },
        { type: 5, data: 'alias.example.com' },
        { type: 1, data: '127.0.0.1' },
        { type: 1, data: 'not-an-ip' }
      ]
    })
    const parsed = parseDohJsonAddresses('example.com', body)
    expect(parsed).toEqual([{ address: '93.184.216.34', family: 4 }, { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 }])
    expect(parseDohJsonAddresses('example.com', 'not json')).toEqual([])
    expect(parseDohJsonAddresses('example.com', '')).toEqual([])
    expect(parseDohJsonAddresses('example.com', JSON.stringify({}))).toEqual([])
  })
  it('validates literal addresses', () => {
    expect(parseLiteralAddress('h', '93.184.216.34', 1)).toEqual({ address: '93.184.216.34', family: 4 })
    expect(parseLiteralAddress('h', '999.1.1.1', 1)).toBeNull()
    expect(parseLiteralAddress('h', '2606:4700::1111', 28)).toEqual({ address: '2606:4700::1111', family: 6 })
    expect(parseLiteralAddress('h', 'not:valid::addr::', 28)).toBeNull()
    expect(parseLiteralAddress('h', '93.184.216.34', 28)).toBeNull()
    expect(parseLiteralAddress('h', '93.184.216.34', 5)).toBeNull()
  })
})

describe('lookupWithFallback', () => {
  const v4: ResolvedAddress = { address: '93.184.216.34', family: 4 }
  const v6: ResolvedAddress = { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 }
  let now = 1_000_000
  const deps = () => ({
    now: () => now,
    systemLookup: async (): Promise<ResolvedAddress[]> => [v6, v4],
    dohLookup: async (): Promise<ResolvedAddress[]> => [{ address: '8.8.4.4', family: 4 }]
  })
  beforeEach(() => {
    clearDnsCache()
    now = 1_000_000
  })

  it('returns IPv4 first from the system resolver', async () => {
    const res = await lookupWithFallback('example.com', {}, deps())
    expect(res.map((a) => a.address)).toEqual(['93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946'])
  })
  it('caches fresh lookups and re-resolves after the fresh TTL', async () => {
    let calls = 0
    const d = { ...deps(), systemLookup: async () => { calls++; return [v4] } }
    await lookupWithFallback('example.com', {}, d)
    await lookupWithFallback('example.com', {}, d)
    expect(calls).toBe(1)
    now += FRESH_TTL_MS + 1
    await lookupWithFallback('example.com', {}, d)
    expect(calls).toBe(2)
  })
  it('dedupes concurrent in-flight lookups', async () => {
    let calls = 0
    const d = { ...deps(), systemLookup: async () => { calls++; await new Promise((r) => setTimeout(r, 20)); return [v4] } }
    const [a, b] = await Promise.all([lookupWithFallback('example.com', {}, d), lookupWithFallback('example.com', {}, d)])
    expect(calls).toBe(1)
    expect(a[0].address).toBe('93.184.216.34')
    expect(b[0].address).toBe('93.184.216.34')
  })
  it('uses DoH when the system lookup fails', async () => {
    let dohCalls = 0
    const d = { ...deps(), systemLookup: async (): Promise<ResolvedAddress[]> => { throw new Error('ENOTFOUND') }, dohLookup: async (): Promise<ResolvedAddress[]> => { dohCalls++; return [{ address: '8.8.4.4', family: 4 }] } }
    const res = await lookupWithFallback('example.com', {}, d)
    expect(dohCalls).toBe(1)
    expect(res).toEqual([{ address: '8.8.4.4', family: 4 }])
  })
  it('uses DoH when the system lookup sinkholes a public host', async () => {
    let dohCalls = 0
    const d = { ...deps(), systemLookup: async (): Promise<ResolvedAddress[]> => [{ address: '127.0.0.1', family: 4 }], dohLookup: async (): Promise<ResolvedAddress[]> => { dohCalls++; return [v4] } }
    const res = await lookupWithFallback('example.com', {}, d)
    expect(dohCalls).toBe(1)
    expect(res[0].address).toBe('93.184.216.34')
  })
  it('falls back to a stale cache entry after both resolvers fail', async () => {
    let fail = false
    const d = {
      ...deps(),
      systemLookup: async (): Promise<ResolvedAddress[]> => { if (fail) throw new Error('ENOTFOUND'); return [v4] },
      dohLookup: async (): Promise<ResolvedAddress[]> => { throw new Error('doh down') }
    }
    await lookupWithFallback('example.com', {}, d)
    fail = true
    now += FRESH_TTL_MS + 1000
    const res = await lookupWithFallback('example.com', {}, d)
    expect(res[0].address).toBe('93.184.216.34')
    // Beyond the stale TTL there is nothing left
    now += STALE_FALLBACK_TTL_MS
    await expect(lookupWithFallback('example.com', {}, d)).rejects.toThrow('ENOTFOUND')
  })
  it('applies a negative cooldown when everything fails', async () => {
    let systemCalls = 0
    const d = {
      ...deps(),
      systemLookup: async (): Promise<ResolvedAddress[]> => { systemCalls++; throw new Error('ENOTFOUND') },
      dohLookup: async (): Promise<ResolvedAddress[]> => []
    }
    await expect(lookupWithFallback('example.com', {}, d)).rejects.toThrow('ENOTFOUND')
    await expect(lookupWithFallback('example.com', {}, d)).rejects.toThrow('DNS temporarily unavailable')
    expect(systemCalls).toBe(1)
    now += NEGATIVE_COOLDOWN_MS + 1
    await expect(lookupWithFallback('example.com', {}, d)).rejects.toThrow('ENOTFOUND')
    expect(systemCalls).toBe(2)
  })
  it('filters by family and handles literals', async () => {
    const d = deps()
    const only6 = await lookupWithFallback('example.com', { family: 6 }, d)
    expect(only6).toEqual([v6])
    const only4 = await lookupWithFallback('example.com', { family: 4 }, d)
    expect(only4).toEqual([v4])
    clearDnsCache()
    expect(await lookupWithFallback('1.2.3.4', {}, d)).toEqual([{ address: '1.2.3.4', family: 4 }])
    expect(await lookupWithFallback('2606:4700::1111', {}, d)).toEqual([{ address: '2606:4700::1111', family: 6 }])
  })
  it('falls back to the injected DoH lookup when the system lookup fails', async () => {
    let dohCalls = 0
    const d = { ...deps(), systemLookup: async () => { throw new Error('ENOTFOUND') }, dohLookup: async () => { dohCalls++; return [v4] } }
    const res = await lookupWithFallback('example.com', {}, d)
    expect(dohCalls).toBe(1)
    expect(res[0].address).toBe('93.184.216.34')
  })
})

describe('createObsidianLookup callback interface', () => {
  beforeEach(() => clearDnsCache())
  it('returns a single address by default and an array with all=true', async () => {
    const deps = {
      now: () => 1_000_000,
      systemLookup: async (): Promise<ResolvedAddress[]> => [{ address: '2606:4700::1111', family: 6 }, { address: '93.184.216.34', family: 4 }],
      dohLookup: async (): Promise<ResolvedAddress[]> => []
    }
    const lookup = createObsidianLookup(deps)
    const single = await new Promise<{ address: unknown; family?: number }>((resolve, reject) => {
      lookup('example.com', {}, (err, address, family) => (err ? reject(err) : resolve({ address, family })))
    })
    expect(single.address).toBe('93.184.216.34')
    expect(single.family).toBe(4)
    const all = await new Promise<unknown>((resolve, reject) => {
      lookup('example.com', { all: true }, (err, addresses) => (err ? reject(err) : resolve(addresses)))
    })
    expect(all).toEqual([{ address: '93.184.216.34', family: 4 }, { address: '2606:4700::1111', family: 6 }])
  })
  it('delivers errors to the callback', async () => {
    const lookup = createObsidianLookup({ systemLookup: async () => { throw new Error('x') }, dohLookup: async () => [], now: () => 1 })
    const err = await new Promise<NodeJS.ErrnoException | null>((resolve) => {
      lookup('unknown.example.com', {}, (e) => resolve(e))
    })
    expect(String(err?.message)).toContain('ENOTFOUND')
  })
})

describe('lookupViaDoh', () => {
  it('uses the injected fetch and stops on the first successful endpoint', async () => {
    const calls: string[] = []
    const fetchFn = (async (url: string) => {
      calls.push(url)
      if (url.includes('1.1.1.1')) {
        return new Response(JSON.stringify({ Answer: [{ type: 1, data: '93.184.216.34' }] }), { status: 200 })
      }
      return new Response('nope', { status: 500 })
    }) as unknown as typeof fetch
    const res = await lookupViaDoh('example.com', fetchFn)
    expect(res).toEqual([{ address: '93.184.216.34', family: 4 }])
    expect(calls.length).toBe(1)
    expect(calls[0]).toContain('name=example.com&type=A')
  })
  it('returns an empty list for non-public hosts without any fetch', async () => {
    let called = 0
    const fetchFn = (async () => { called++; return new Response('') }) as unknown as typeof fetch
    expect(await lookupViaDoh('localhost', fetchFn)).toEqual([])
    expect(called).toBe(0)
  })
  it('tries the next endpoint when one fails', async () => {
    const calls: string[] = []
    const fetchFn = (async (url: string) => {
      calls.push(url)
      if (url.includes('1.1.1.1')) throw new Error('reset')
      return new Response(JSON.stringify({ Answer: [{ type: 1, data: '93.184.216.34' }] }), { status: 200 })
    }) as unknown as typeof fetch
    const res = await lookupViaDoh('example.com', fetchFn)
    expect(res[0].address).toBe('93.184.216.34')
    expect(calls.length).toBe(2)
  })
})
