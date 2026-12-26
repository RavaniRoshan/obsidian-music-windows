/**
 * Port of Android core/sources/monochrome/MonochromeQuality.kt.
 * Streaming & download quality tiers for remote lossless (Monochrome) playback.
 */

export type MonochromeFocusQuality = 'HI_RES_LOSSLESS' | 'LOSSLESS' | 'DOLBY_ATMOS' | 'HIGH' | 'LOW'

export type MonochromeListenParam = 'lossless' | 'high' | 'low'

export interface MonochromeQualityDef {
  key: MonochromeFocusQuality
  apiToken: string
  listenParam: MonochromeListenParam
  label: string
  detail: string
  codecSummary: string
  isLosslessTier: boolean
  isHiResTier: boolean
  isDolbyAtmosTier: boolean
}

export const MONOCHROME_QUALITIES: Record<MonochromeFocusQuality, MonochromeQualityDef> = {
  HI_RES_LOSSLESS: {
    key: 'HI_RES_LOSSLESS',
    apiToken: 'HI_RES_LOSSLESS',
    listenParam: 'lossless',
    label: 'Hi-Res Lossless',
    detail: 'Up to 24-bit / 192 kHz FLAC (FLAC_HIRES) · studio master when available',
    codecSummary: 'FLAC 24-bit Hi-Res',
    isLosslessTier: true,
    isHiResTier: true,
    isDolbyAtmosTier: false
  },
  LOSSLESS: {
    key: 'LOSSLESS',
    apiToken: 'LOSSLESS',
    listenParam: 'lossless',
    label: 'Lossless (CD)',
    detail: '16-bit / 44.1 kHz FLAC (FLAC) · bit-exact CD quality',
    codecSummary: 'FLAC 16-bit',
    isLosslessTier: true,
    isHiResTier: false,
    isDolbyAtmosTier: false
  },
  DOLBY_ATMOS: {
    key: 'DOLBY_ATMOS',
    apiToken: 'DOLBY_ATMOS_EAC3_HIGH',
    listenParam: 'lossless',
    label: 'Dolby Atmos',
    detail: 'E-AC-3 JOC spatial mix (EAC3_JOC) · falls back to Lossless if stereo-only',
    codecSummary: 'Dolby Atmos E-AC-3',
    isLosslessTier: false,
    isHiResTier: false,
    isDolbyAtmosTier: true
  },
  HIGH: {
    key: 'HIGH',
    apiToken: 'HIGH',
    listenParam: 'high',
    label: 'High (AAC 320)',
    detail: 'Up to 320 kbps AAC-LC · balanced clarity & bandwidth',
    codecSummary: 'AAC 320kbps',
    isLosslessTier: false,
    isHiResTier: false,
    isDolbyAtmosTier: false
  },
  LOW: {
    key: 'LOW',
    apiToken: 'LOW',
    listenParam: 'low',
    label: 'Low Data (AAC 96)',
    detail: '96 kbps HE-AAC · minimal data consumption',
    codecSummary: 'AAC 96kbps',
    isLosslessTier: false,
    isHiResTier: false,
    isDolbyAtmosTier: false
  }
}

export const MONOCHROME_QUALITY_ORDER: MonochromeFocusQuality[] = ['HI_RES_LOSSLESS', 'LOSSLESS', 'DOLBY_ATMOS', 'HIGH', 'LOW']

export function monochromeQualityFromName(raw?: string | null): MonochromeFocusQuality {
  if (!raw || !raw.trim()) return 'HI_RES_LOSSLESS'
  const upper = raw.trim().toUpperCase()
  if (upper in MONOCHROME_QUALITIES) return upper as MonochromeFocusQuality
  const byToken = MONOCHROME_QUALITY_ORDER.find((k) => MONOCHROME_QUALITIES[k].apiToken === upper)
  if (byToken) return byToken
  if (upper.includes('HI_RES') || upper.includes('HIRES')) return 'HI_RES_LOSSLESS'
  if (upper.includes('ATMOS') || upper.includes('EAC3')) return 'DOLBY_ATMOS'
  if (upper.includes('LOSS') || upper.includes('FLAC')) return 'LOSSLESS'
  if (upper.includes('LOW')) return 'LOW'
  if (upper.includes('HIGH')) return 'HIGH'
  return 'HI_RES_LOSSLESS'
}

/**
 * Ordered resolution priority starting with the focused quality and degrading cleanly
 * to the best available quality for that track.
 */
export function fallbackChain(focus: MonochromeFocusQuality, allowDolbyAtmos: boolean = true): MonochromeFocusQuality[] {
  let ranked: MonochromeFocusQuality[]
  if (allowDolbyAtmos && focus === 'DOLBY_ATMOS') {
    ranked = ['DOLBY_ATMOS', 'HI_RES_LOSSLESS', 'LOSSLESS', 'HIGH', 'LOW']
  } else {
    switch (focus) {
      case 'HI_RES_LOSSLESS':
        ranked = ['HI_RES_LOSSLESS', 'LOSSLESS', 'HIGH', 'LOW']
        break
      case 'LOSSLESS':
        ranked = ['LOSSLESS', 'HI_RES_LOSSLESS', 'HIGH', 'LOW']
        break
      case 'DOLBY_ATMOS':
        ranked = ['HI_RES_LOSSLESS', 'LOSSLESS', 'HIGH', 'LOW']
        break
      case 'HIGH':
        ranked = ['HIGH', 'LOSSLESS', 'LOW']
        break
      case 'LOW':
        ranked = ['LOW', 'HIGH']
        break
    }
  }
  return Array.from(new Set(ranked))
}
