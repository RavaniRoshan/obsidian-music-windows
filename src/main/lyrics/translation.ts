/**
 * Port of Android core/music/lyrics/LyricsTranslation.kt.
 * Batches lines under 3,200 chars with sentinel markers and calls Google Translate's
 * key-less endpoint used by Chrome's dictionary extension.
 */
import type { LyricsLine } from '../../shared/types'

export const TRANSLATE_ENDPOINT = 'https://translate.googleapis.com/translate_a/single'
export const MAX_BATCH_CHARS = 3200
export const MAX_PARALLEL_REQUESTS = 2
const TRANSLATE_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
const MESSAGE_MARKER_REGEX = /\uE000\d{4}\uE001/

function marker(index: number): string {
  return `\uE000${String(index).padStart(4, '0')}\uE001`
}

interface LineSlot {
  originalIndex: number
  text: string
  isHeader: boolean
}

interface TranslationBatch {
  slots: LineSlot[]
  payload: string
}

interface BatchAnswer {
  translations: string[]
  sourceLanguage: string
}

export function createTranslationBatches(slots: LineSlot[]): TranslationBatch[] {
  const batches: TranslationBatch[] = []
  let current: LineSlot[] = []
  let length = 0
  const flush = (): void => {
    if (current.length === 0) return
    let payload = ''
    current.forEach((slot, index) => {
      if (index > 0) payload += '\n' + marker(index) + '\n'
      payload += slot.text
    })
    batches.push({ slots: [...current], payload })
    current = []
    length = 0
  }
  for (const slot of slots) {
    const added = slot.text.length + 10
    if (current.length > 0 && length + added > MAX_BATCH_CHARS) flush()
    current.push(slot)
    length += added
  }
  flush()
  return batches
}

export async function requestTranslationBatch(batch: TranslationBatch, target: string): Promise<BatchAnswer | null> {
  try {
    const body = new URLSearchParams()
    body.set('client', 'dict-chrome-ex')
    body.set('sl', 'auto')
    body.set('tl', target)
    body.set('dt', 't')
    body.set('q', batch.payload)
    const res = await fetch(TRANSLATE_ENDPOINT, {
      method: 'POST',
      headers: {
        'User-Agent': TRANSLATE_UA,
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8'
      },
      body: body.toString(),
      signal: AbortSignal.timeout(15_000)
    })
    if (!res.ok) return null
    const raw = await res.json() as unknown[]
    const sentences = raw[0]
    if (!Array.isArray(sentences)) return null
    const sourceLanguage = typeof raw[2] === 'string' ? raw[2] : 'auto'
    let full = ''
    for (const sentence of sentences as unknown[]) {
      if (Array.isArray(sentence)) {
        const seg = sentence[0]
        if (typeof seg === 'string') full += seg
      }
    }
    const pieces = full.split(MESSAGE_MARKER_REGEX).map((p) => p.trim())
    const aligned = batch.slots.map((slot, idx) => {
      const piece = pieces[idx]
      return piece !== undefined && piece.length > 0 ? piece : slot.text
    })
    return { translations: aligned, sourceLanguage }
  } catch {
    return null
  }
}

export interface LyricsTranslationOutcome {
  lines: LyricsLine[]
  sourceLanguage: string
}

/**
 * Translates lyric lines, attaching `translatedText` to each line while preserving the
 * original text and timing. Returns null when translation is unavailable.
 */
export async function translateLyrics(lines: LyricsLine[], targetLanguage: string): Promise<LyricsTranslationOutcome | null> {
  if (!lines || lines.length === 0 || !targetLanguage || !targetLanguage.trim()) return null
  const target = targetLanguage.trim().toLowerCase()

  const slots: LineSlot[] = []
  lines.forEach((line, index) => {
    const txt = (line.text ?? '').trim()
    if (!txt) return
    const isHeader = txt.startsWith('[') && txt.endsWith(']')
    const cleanText = isHeader ? txt.slice(1, -1).trim() : txt
    slots.push({ originalIndex: index, text: cleanText, isHeader })
  })
  if (slots.length === 0) return null

  const batches = createTranslationBatches(slots)
  const answers: (BatchAnswer | null)[] = []
  for (let i = 0; i < batches.length; i += MAX_PARALLEL_REQUESTS) {
    const group = batches.slice(i, i + MAX_PARALLEL_REQUESTS)
    const groupAnswers = await Promise.all(group.map((b) => requestTranslationBatch(b, target)))
    answers.push(...groupAnswers)
  }
  if (answers.some((a) => a === null)) return null
  const completed = answers.filter((a): a is BatchAnswer => a !== null)
  const sourceLanguage = completed[0]?.sourceLanguage ?? 'auto'
  if (sourceLanguage.toLowerCase() === target) return { lines, sourceLanguage }

  const allTranslations = completed.flatMap((a) => a.translations)
  const translatedLines: LyricsLine[] = lines.map((line, index) => {
    const slotIndex = slots.findIndex((s) => s.originalIndex === index)
    if (slotIndex < 0) return { ...line, translatedText: null }
    const raw = allTranslations[slotIndex]
    if (!raw || !raw.trim()) return { ...line, translatedText: null }
    const isHeader = slots[slotIndex].isHeader
    const translatedText = isHeader ? `[${raw.trim()}]` : raw.trim()
    return { ...line, translatedText }
  })
  return { lines: translatedLines, sourceLanguage }
}
