/**
 * Port of Android core/network/NetworkModule.kt :: ObsidianDns.
 *
 * Prefers IPv4 addresses before IPv6 (keeping IPv6-only fallback), caches lookups with a fresh
 * TTL and a stale fallback, dedupes in-flight requests, applies a negative cooldown, and falls
 * back to DNS-over-HTTPS (Cloudflare 1.1.1.1 / Google 8.8.8.8) when the system resolver fails
 * or sinkholes a public hostname to loopback.
 *
 * `installObsidianDns()` patches Node's `dns.lookup` / `dns.promises.lookup` (used by the built-in
 * fetch / net / http stack) with this resolver and sets Node's default DNS result order to IPv4-first.
 */
import dns from 'node:dns'
import type { LookupAddress } from 'node:dns'
import { log } from '../logging/logger'

// Captured before any patching so our system resolver never recurses.
const nativeCallbackLookup = dns.lookup.bind(dns)
const nativePromiseLookup = dns.promises.lookup.bind(dns.promises)

const TAG = 'ObsidianDns'

export const FRESH_TTL_MS = 5 * 60_000
export const STALE_FALLBACK_TTL_MS = 15 * 60_000
export const NEGATIVE_COOLDOWN_MS = 5_000
export const MAX_CACHE_ENTRIES = 128
export const DOH_BUDGET_MS = 4_000
export const DOH_BOOTSTRAP_IPS = new Set(['1.1.1.1', '1.0.0.1', '8.8.8.8', '8.8.4.4'])
const IPV4_LITERAL_REGEX = /^\d{1,3}(\.\d{1,3}){3}$/

export interface ResolvedAddress {
  address: string
  family: 4 | 6
}

interface CacheEntry {
  addresses: ResolvedAddress[]
  resolvedAtMs: number
}

interface NetworkCache {
  positiveCache: Map<string, CacheEntry>
  negativeUntil: Map<string, number>
  inFlightLookups: Map<string, Promise<ResolvedAddress[]>>
}

let networkCache: NetworkCache = { positiveCache: new Map(), negativeUntil: new Map(), inFlightLookups: new Map() }

export function clearDnsCache(): void {
  networkCache = { positiveCache: new Map(), negativeUntil: new Map(), inFlightLookups: new Map() }
}

export function isPublicInternetHost(hostname: string): boolean {
  const clean = (hostname ?? '').trim().toLowerCase().replace(/\.$/, '')
  if (!clean || clean === 'localhost') return false
  if (!clean.includes('.')) return false
  if (IPV4_LITERAL_REGEX.test(clean) || clean.includes(':')) return false
  return !(
    clean.endsWith('.local') ||
    clean.endsWith('.lan') ||
    clean.endsWith('.home') ||
    clean.endsWith('.internal') ||
    clean.endsWith('.arpa')
  )
}

export function orderAddresses(addresses: ResolvedAddress[]): ResolvedAddress[] {
  if (!addresses || addresses.length <= 1) return addresses ?? []
  return [...addresses.filter((a) => a.family === 4), ...addresses.filter((a) => a.family !== 4)]
}

export function isLocalAddress(address: string): boolean {
  const a = (address ?? '').trim().toLowerCase()
  if (!a) return false
  if (a === '::' || a === '::1' || a === '0:0:0:0:0:0:0:1' || a === '0:0:0:0:0:0:0:0') return true
  if (a.startsWith('::ffff:')) return isLocalAddress(a.slice(7))
  if (IPV4_LITERAL_REGEX.test(a)) {
    const first = Number(a.split('.')[0])
    return a.startsWith('127.') || first === 0
  }
  if (a.startsWith('fe80:') || a.startsWith('fc') || a.startsWith('fd')) return true
  return false
}

export function isSinkholeResponse(hostname: string, addresses: ResolvedAddress[]): boolean {
  if (!isPublicInternetHost(hostname) || addresses.length === 0) return false
  return addresses.every((a) => isLocalAddress(a.address))
}

export function parseLiteralAddress(hostname: string, literal: string, recordType: number): ResolvedAddress | null {
  const raw = (literal ?? '').trim()
  if (!raw) return null
  if (recordType === 1) {
    if (!IPV4_LITERAL_REGEX.test(raw)) return null
    const parts = raw.split('.')
    if (parts.some((p) => Number(p) > 255)) return null
    return { address: raw, family: 4 }
  }
  if (recordType === 28) {
    if (!raw.includes(':')) return null
    if (/[^0-9a-fA-F:.]/.test(raw)) return null
    try {
      // Reject malformed literals by round-tripping through URL
      const normalized = new URL(`http://[${raw}]/`).hostname.replace(/^\[|\]$/g, '')
      return { address: normalized, family: 6 }
    } catch {
      return null
    }
  }
  void hostname
  return null
}

/** Parses a Google/Cloudflare DoH JSON answer into public addresses (A/AAAA only). */
export function parseDohJsonAddresses(hostname: string, jsonBody: string): ResolvedAddress[] {
  if (!jsonBody || !jsonBody.trim()) return []
  try {
    const root = JSON.parse(jsonBody) as { Answer?: { type?: number; data?: string }[] }
    const answers = root.Answer
    if (!Array.isArray(answers)) return []
    const out: ResolvedAddress[] = []
    for (const entry of answers) {
      const type = Number(entry?.type ?? -1)
      if (type !== 1 && type !== 28) continue
      const addr = parseLiteralAddress(hostname, String(entry?.data ?? ''), type)
      if (!addr) continue
      if (isLocalAddress(addr.address)) continue
      if (!out.some((a) => a.address === addr.address)) out.push(addr)
    }
    return out
  } catch {
    return []
  }
}

export const DOH_ENDPOINT_PATTERN = (encodedHost: string, type: string): string => `dns-query?name=${encodedHost}&type=${type}`

/** Queries Cloudflare and Google DoH JSON endpoints through bootstrap IP URLs (no system DNS needed). */
export async function lookupViaDoh(
  hostname: string,
  fetchFn: typeof fetch = globalThis.fetch,
  timeoutMs: number = DOH_BUDGET_MS
): Promise<ResolvedAddress[]> {
  if (!isPublicInternetHost(hostname)) return []
  const encoded = encodeURIComponent(hostname)
  const endpoints = [
    `https://1.1.1.1/dns-query?name=${encoded}&type=A`,
    `https://8.8.8.8/resolve?name=${encoded}&type=A`,
    `https://1.0.0.1/dns-query?name=${encoded}&type=A`,
    `https://1.1.1.1/dns-query?name=${encoded}&type=AAAA`,
    `https://8.8.8.8/resolve?name=${encoded}&type=AAAA`
  ]
  const deadline = Date.now() + timeoutMs
  for (const url of endpoints) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) break
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), Math.min(remaining, 2000))
      try {
        const res = await fetchFn(url, { headers: { Accept: 'application/dns-json' }, signal: controller.signal })
        if (!res.ok) continue
        const body = await res.text()
        const addrs = parseDohJsonAddresses(hostname, body)
        if (addrs.length > 0) return orderAddresses(addrs)
      } finally {
        clearTimeout(timer)
      }
    } catch {
      // Try the next endpoint
    }
  }
  return []
}

export interface DnsDeps {
  systemLookup: (hostname: string) => Promise<ResolvedAddress[]>
  dohLookup: (hostname: string) => Promise<ResolvedAddress[]>
  now: () => number
}

function defaultDeps(): DnsDeps {
  return {
    systemLookup: async (hostname) => {
      const res = await nativePromiseLookup(hostname, { all: true, verbatim: true })
      return res.map((r) => ({ address: r.address, family: r.family === 6 ? 6 : 4 }))
    },
    dohLookup: (hostname) => lookupViaDoh(hostname),
    now: () => Date.now()
  }
}

function rememberPositive(key: string, addresses: ResolvedAddress[], nowMs: number): void {
  const cache = networkCache.positiveCache
  cache.delete(key)
  cache.set(key, { addresses, resolvedAtMs: nowMs })
  while (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) break
    cache.delete(oldest)
  }
}

function filterByFamily(addresses: ResolvedAddress[], family: number | undefined): ResolvedAddress[] {
  if (family === 4 || family === 6) return addresses.filter((a) => a.family === family)
  return addresses
}

/**
 * Resolves a hostname following the Android ObsidianDns policy.
 * Returns ordered addresses (IPv4 first) or throws when nothing resolves.
 */
export async function lookupWithFallback(
  hostname: string,
  options: { family?: number; all?: boolean } = {},
  deps: Partial<DnsDeps> = {}
): Promise<ResolvedAddress[]> {
  const { systemLookup, dohLookup, now } = { ...defaultDeps(), ...deps }
  const host = (hostname ?? '').trim().toLowerCase().replace(/\.$/, '')
  if (!host) throw new Error('Empty hostname')

  // Literal IPs don't need lookup
  if (IPV4_LITERAL_REGEX.test(host)) return filterByFamily([{ address: host, family: 4 }], options.family)
  if (host.includes(':') || (host.startsWith('[') && host.endsWith(']'))) {
    const literal = host.replace(/^\[|\]$/g, '')
    return filterByFamily([{ address: literal, family: 6 }], options.family)
  }

  const nowMs = now()
  const cached = networkCache.positiveCache.get(host)
  if (cached && nowMs - cached.resolvedAtMs < FRESH_TTL_MS) {
    const filtered = filterByFamily(orderAddresses(cached.addresses), options.family)
    if (filtered.length > 0) return filtered
  }
  const negUntil = networkCache.negativeUntil.get(host)
  if (negUntil !== undefined && nowMs < negUntil) {
    const stale = cached && nowMs - cached.resolvedAtMs < STALE_FALLBACK_TTL_MS ? filterByFamily(cached.addresses, options.family) : []
    if (stale.length > 0) return stale
    throw Object.assign(new Error(`DNS temporarily unavailable for ${host}`), { code: 'ENOTFOUND' })
  }

  let inFlight = networkCache.inFlightLookups.get(host)
  if (!inFlight) {
    inFlight = (async () => {
      let addresses: ResolvedAddress[] = []
      let systemFailed = false
      try {
        const system = await systemLookup(host)
        addresses = Array.isArray(system) ? system.map((a) => ({ address: a.address, family: a.family === 6 ? 6 : 4 })) : []
        if (isSinkholeResponse(host, addresses)) {
          log.warn(TAG, `System resolver returned a loopback sinkhole for ${host}; trying DNS-over-HTTPS`)
          addresses = []
        }
      } catch {
        systemFailed = true
      }
      const ordered = orderAddresses(addresses)
      if (ordered.length === 0) {
        try {
          const doh = await dohLookup(host)
          if (Array.isArray(doh) && doh.length > 0) addresses = orderAddresses(doh)
        } catch {
          // ignore
        }
      }
      if (addresses.length > 0) {
        rememberPositive(host, addresses, now())
        networkCache.negativeUntil.delete(host)
        return addresses
      }
      const stale = networkCache.positiveCache.get(host)
      if (stale && now() - stale.resolvedAtMs < STALE_FALLBACK_TTL_MS) {
        log.debug(TAG, `Using stale DNS entry for ${host}${systemFailed ? ' (system lookup failed)' : ''}`)
        return stale.addresses
      }
      networkCache.negativeUntil.set(host, now() + NEGATIVE_COOLDOWN_MS)
      throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: 'ENOTFOUND' })
    })()
    networkCache.inFlightLookups.set(host, inFlight)
    inFlight.finally(() => networkCache.inFlightLookups.delete(host)).catch(() => undefined)
  }

  const resolved = await inFlight
  const filtered = filterByFamily(orderAddresses(resolved), options.family)
  if (filtered.length === 0) {
    throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: 'ENOTFOUND' })
  }
  return filtered
}

/**
 * Builds a Node `dns.lookup`-compatible function using lookupWithFallback.
 * `options.all = true` returns [{ address, family }]; otherwise the first address is used.
 */
export function createObsidianLookup(deps: Partial<DnsDeps> = {}): typeof dns.lookup {
  const lookupFn = (hostname: string, options: unknown, callback?: unknown): void => {
    let opts: { family?: number; all?: boolean } = {}
    let cb = callback as ((err: NodeJS.ErrnoException | null, address?: unknown, family?: number) => void) | undefined
    if (typeof options === 'function') {
      cb = options as typeof cb
    } else if (options && typeof options === 'object') {
      opts = options as { family?: number; all?: boolean }
    }
    const done = cb ?? (() => undefined)
    lookupWithFallback(hostname, opts, deps)
      .then((addresses) => {
        if (opts.all) {
          const out: LookupAddress[] = addresses.map((a) => ({ address: a.address, family: a.family }))
          done(null, out)
        } else {
          const first = addresses[0]
          done(null, first.address, first.family)
        }
      })
      .catch((error) => done(error as NodeJS.ErrnoException))
  }
  return lookupFn as unknown as typeof dns.lookup
}

let dnsInstalled = false

/**
 * Installs the ObsidianDns resolver for the whole main process by patching `dns.lookup` and
 * `dns.promises.lookup` (the built-in fetch/net/http stack calls them), and sets IPv4-first order.
 */
export function installObsidianDns(): void {
  if (dnsInstalled) return
  dnsInstalled = true
  try {
    dns.setDefaultResultOrder('ipv4first')
  } catch {
    // ignore
  }
  try {
    const lookup = createObsidianLookup({
      systemLookup: async (hostname) => {
        const res = await new Promise<LookupAddress[]>((resolve, reject) => {
          nativeCallbackLookup(hostname, { all: true, verbatim: true }, (err, addresses) => {
            if (err) reject(err)
            else resolve(addresses)
          })
        })
        return res.map((r) => ({ address: r.address, family: r.family === 6 ? 6 : 4 }))
      }
    });
    dns.lookup = lookup as typeof dns.lookup;
    dns.promises.lookup = (async (hostname: string, options?: unknown) => {
      const opts = (options && typeof options === 'object' ? options : {}) as { family?: number; all?: boolean };
      const addresses = await lookupWithFallback(hostname, opts);
      if (opts.all) return addresses.map((a) => ({ address: a.address, family: a.family }));
      return { address: addresses[0].address, family: addresses[0].family };
    }) as unknown as typeof dns.promises.lookup
    log.info(TAG, 'Obsidian DNS installed process-wide (IPv4-first, DoH fallback)')
  } catch (error) {
    log.warn(TAG, `Could not install Obsidian DNS: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** Backwards-compatible alias. */
export const installObsidianFetch = installObsidianDns

export function resetObsidianDnsForTests(): void {
  dnsInstalled = false
  clearDnsCache()
}

export function resetObsidianFetchForTests(): void {
  resetObsidianDnsForTests()
}
