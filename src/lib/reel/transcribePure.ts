/**
 * Hindi captions for IANS statement Reels (30 Dec 2026 growth plan, owner "haan krdo" to about ₹6 a day for captions): the
 * speaker's words come from OpenAI speech-to-text (whisper-1, about $0.006 a minute). Pure helpers, unit-tested.
 */
export interface CaptionSegment {
  start: number
  end: number
  text: string
}

/** Audio sent by the workflow: base64 MP3, at most about 1.5 MB (a 3-minute clip at 64 kbit/s). */
export const MAX_AUDIO_BYTES = 1_600_000

const DEV = /[\u0900-\u097F]/g
const LETTER = /\p{L}/gu

/**
 * The segments worth showing: Devanagari text (Hindi as the speaker said it; a segment written in another script, as whisper
 * sometimes does, is left out), ordered, trimmed, without repeats (whisper's loops on silence).
 */
export function captionSegments(raw: unknown, maxSeconds = 180): CaptionSegment[] {
  const list = Array.isArray((raw as { segments?: unknown })?.segments) ? (raw as { segments: unknown[] }).segments : []
  const out: CaptionSegment[] = []
  for (const s of list) {
    const seg = s as { start?: unknown; end?: unknown; text?: unknown }
    const start = Number(seg.start)
    const end = Number(seg.end)
    const text = typeof seg.text === 'string' ? seg.text.replace(/\s+/g, ' ').trim() : ''
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || start > maxSeconds || !text) continue
    const letters = text.match(LETTER)?.length ?? 0
    const dev = text.match(DEV)?.length ?? 0
    if (!letters || dev / letters < 0.6) continue
    if (out.length && out[out.length - 1].text === text) continue
    out.push({ start: Math.round(start * 100) / 100, end: Math.round(Math.min(end, maxSeconds) * 100) / 100, text: text.slice(0, 300) })
  }
  return out.slice(0, 60)
}
